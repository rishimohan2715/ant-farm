// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IGroth16PathVerifier {
    function verifyProof(
        uint256[2] calldata a,
        uint256[2][2] calldata b,
        uint256[2] calldata c,
        uint256[2] calldata input
    ) external view returns (bool);
}

contract AntJudge {
    uint256 public constant GRID_SIZE = 100;
    uint256 public constant SNARK_SCALAR_FIELD =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint256 public immutable MAX_ALLOWED_DISTANCE;
    address public immutable owner;

    IGroth16PathVerifier public groth16Verifier;

    struct PathCommit {
        bytes32 pathHash;
        uint256 commitBlock;
        bool revealed;
    }

    uint256[] private foodX;
    uint256[] private foodY;

    mapping(address => uint256) public pheromoneBalance;
    mapping(bytes32 => bool) public usedProofs;
    mapping(address => PathCommit) public pathCommits;

    error LengthMismatch();
    error EmptyPath();
    error OutOfBounds(uint256 x, uint256 y);
    error DiscontinuousStep(uint256 index);
    error FoodSourceMissed(uint256 foodIndex);
    error DistanceTooHigh(uint256 distance, uint256 threshold);
    error InvalidDistanceThreshold();
    error InvalidZKProof();
    error ProofAlreadyUsed();
    error InvalidPathHashCommit();
    error ActiveCommitExists();
    error MissingPathCommit();
    error CommitNotReady(uint256 currentBlock, uint256 commitBlock);
    error CommitExpired(uint256 currentBlock, uint256 commitBlock);
    error CommitPathMismatch();
    error Unauthorized();
    error InvalidVerifierAddress();
    error Groth16VerifierNotSet();
    error InvalidSnarkProof();

    event PathVerified(address indexed ant, uint256 distance, uint256 reward);
    event ZKPathVerified(address indexed ant, uint256 distance, uint256 reward, bytes32 zkProof);
    event PathCommitted(address indexed ant, bytes32 indexed pathHash, uint256 commitBlock);
    event Groth16VerifierSet(address indexed verifier);
    event Groth16PathVerified(address indexed ant, uint256 distance, uint256 reward, bytes32 proofId);

    constructor(uint256[] memory initialFoodX, uint256[] memory initialFoodY, uint256 distanceThreshold) {
        if (initialFoodX.length != initialFoodY.length) revert LengthMismatch();
        if (initialFoodX.length == 0) revert EmptyPath();
        if (distanceThreshold == 0) revert InvalidDistanceThreshold();

        for (uint256 i = 0; i < initialFoodX.length; i++) {
            _assertInBounds(initialFoodX[i], initialFoodY[i]);
            foodX.push(initialFoodX[i]);
            foodY.push(initialFoodY[i]);
        }

        owner = msg.sender;
        MAX_ALLOWED_DISTANCE = distanceThreshold;
    }

    function setGroth16Verifier(address verifier) external {
        if (msg.sender != owner) revert Unauthorized();
        if (verifier == address(0)) revert InvalidVerifierAddress();

        groth16Verifier = IGroth16PathVerifier(verifier);
        emit Groth16VerifierSet(verifier);
    }

    function getFoodLocations() external view returns (uint256[] memory, uint256[] memory) {
        return (foodX, foodY);
    }

    function verifyPath(uint256[] calldata x, uint256[] calldata y)
        external
        returns (uint256 totalDistance, uint256 reward)
    {
        (totalDistance, reward) = _verifyAndRewardPath(x, y, msg.sender);

        emit PathVerified(msg.sender, totalDistance, reward);
    }

    function commitPath(bytes32 pathHash) external {
        if (pathHash == bytes32(0)) revert InvalidPathHashCommit();

        PathCommit memory existing = pathCommits[msg.sender];
        if (existing.pathHash != bytes32(0) && !existing.revealed) {
            revert ActiveCommitExists();
        }

        pathCommits[msg.sender] = PathCommit({
            pathHash: pathHash,
            commitBlock: block.number,
            revealed: false
        });

        emit PathCommitted(msg.sender, pathHash, block.number);
    }

    function verifyCommittedPathWithZK(
        uint256[] calldata x,
        uint256[] calldata y,
        bytes32 zkProof,
        bytes32 salt
    ) external returns (uint256 totalDistance, uint256 reward) {
        PathCommit memory commitData = pathCommits[msg.sender];
        if (commitData.pathHash == bytes32(0)) revert MissingPathCommit();
        if (commitData.revealed) revert ProofAlreadyUsed();
        if (block.number <= commitData.commitBlock) {
            revert CommitNotReady(block.number, commitData.commitBlock);
        }
        if (block.number > commitData.commitBlock + 256) {
            revert CommitExpired(block.number, commitData.commitBlock);
        }

        bytes32 computedPathHash = computePathHash(x, y, salt);
        if (computedPathHash != commitData.pathHash) revert CommitPathMismatch();

        bytes32 challenge = keccak256(
            abi.encodePacked(msg.sender, commitData.commitBlock, blockhash(commitData.commitBlock))
        );
        bytes32 expectedProof = keccak256(abi.encodePacked(computedPathHash, challenge));

        if (expectedProof != zkProof) revert InvalidZKProof();
        if (usedProofs[zkProof]) revert ProofAlreadyUsed();

        usedProofs[zkProof] = true;
        pathCommits[msg.sender].revealed = true;

        (totalDistance, reward) = _verifyAndRewardPath(x, y, msg.sender);

        emit ZKPathVerified(msg.sender, totalDistance, reward, zkProof);
    }

    function verifyCommittedPathWithGroth16(
        uint256[] calldata x,
        uint256[] calldata y,
        bytes32 salt,
        uint256[2] calldata a,
        uint256[2][2] calldata b,
        uint256[2] calldata c
    ) external returns (uint256 totalDistance, uint256 reward) {
        if (address(groth16Verifier) == address(0)) revert Groth16VerifierNotSet();

        (, uint256[2] memory publicInputs) =
            _computeCommitPublicInputs(x, y, salt, msg.sender);

        bool ok = groth16Verifier.verifyProof(a, b, c, publicInputs);
        if (!ok) revert InvalidSnarkProof();

        bytes32 proofId = keccak256(abi.encodePacked(a, b, c, publicInputs));
        if (usedProofs[proofId]) revert ProofAlreadyUsed();

        usedProofs[proofId] = true;
        pathCommits[msg.sender].revealed = true;

        (totalDistance, reward) = _verifyAndRewardPath(x, y, msg.sender);

        emit Groth16PathVerified(msg.sender, totalDistance, reward, proofId);
    }

    function _computeCommitPublicInputs(
        uint256[] calldata x,
        uint256[] calldata y,
        bytes32 salt,
        address ant
    ) private view returns (bytes32 computedPathHash, uint256[2] memory publicInputs) {
        PathCommit memory commitData = pathCommits[ant];
        if (commitData.pathHash == bytes32(0)) revert MissingPathCommit();
        if (commitData.revealed) revert ProofAlreadyUsed();
        if (block.number <= commitData.commitBlock) {
            revert CommitNotReady(block.number, commitData.commitBlock);
        }
        if (block.number > commitData.commitBlock + 256) {
            revert CommitExpired(block.number, commitData.commitBlock);
        }

        computedPathHash = computePathHash(x, y, salt);
        if (computedPathHash != commitData.pathHash) revert CommitPathMismatch();

        bytes32 challenge = keccak256(abi.encodePacked(ant, commitData.commitBlock, blockhash(commitData.commitBlock)));

        publicInputs = [uint256(computedPathHash) % SNARK_SCALAR_FIELD, uint256(challenge) % SNARK_SCALAR_FIELD];
    }

    function verifyPathWithZK(
        uint256[] calldata x,
        uint256[] calldata y,
        bytes32 zkProof,
        bytes32 salt
    ) external returns (uint256 totalDistance, uint256 reward) {
        bytes32 computedProof = _computeZKProof(x, y, salt);
        if (computedProof != zkProof) revert InvalidZKProof();

        if (usedProofs[zkProof]) revert ProofAlreadyUsed();
        usedProofs[zkProof] = true;

        (totalDistance, reward) = _verifyAndRewardPath(x, y, msg.sender);

        emit ZKPathVerified(msg.sender, totalDistance, reward, zkProof);
    }

    function computePathHash(
        uint256[] calldata x,
        uint256[] calldata y,
        bytes32 salt
    ) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(x, y, salt));
    }

    function _computeZKProof(
        uint256[] calldata x,
        uint256[] calldata y,
        bytes32 salt
    ) private pure returns (bytes32) {
        return computePathHash(x, y, salt);
    }

    function _verifyAndRewardPath(
        uint256[] calldata x,
        uint256[] calldata y,
        address ant
    ) private returns (uint256 totalDistance, uint256 reward) {
        uint256 pathLen = x.length;
        if (pathLen != y.length) revert LengthMismatch();
        if (pathLen == 0) revert EmptyPath();

        uint256 prevX = x[0];
        uint256 prevY = y[0];
        _assertInBounds(prevX, prevY);

        bool[] memory found = new bool[](foodX.length);
        _markFoodIfMatched(prevX, prevY, found);

        for (uint256 i = 1; i < pathLen; ) {
            uint256 curX = x[i];
            uint256 curY = y[i];
            _assertInBounds(curX, curY);

            uint256 dx = _absDiff(curX, prevX);
            uint256 dy = _absDiff(curY, prevY);

            if (dx + dy != 1) revert DiscontinuousStep(i);

            unchecked {
                totalDistance += 1;
            }
            _markFoodIfMatched(curX, curY, found);

            prevX = curX;
            prevY = curY;

            unchecked {
                ++i;
            }
        }

        for (uint256 j = 0; j < found.length; ) {
            if (!found[j]) revert FoodSourceMissed(j);
            unchecked {
                ++j;
            }
        }

        if (totalDistance >= MAX_ALLOWED_DISTANCE) {
            revert DistanceTooHigh(totalDistance, MAX_ALLOWED_DISTANCE);
        }

        reward = _computeReward(totalDistance);
        pheromoneBalance[ant] += reward;
    }

    function _markFoodIfMatched(uint256 px, uint256 py, bool[] memory found) private view {
        uint256 len = foodX.length;
        for (uint256 k = 0; k < len; ) {
            if (!found[k] && foodX[k] == px && foodY[k] == py) {
                found[k] = true;
                break;
            }
            unchecked {
                ++k;
            }
        }
    }

    function _computeReward(uint256 distance) private pure returns (uint256) {
        if (distance == 0) {
            return 1e18;
        }

        return 1e18 / distance;
    }

    function _assertInBounds(uint256 px, uint256 py) private pure {
        if (px >= GRID_SIZE || py >= GRID_SIZE) revert OutOfBounds(px, py);
    }

    function _absDiff(uint256 a, uint256 b) private pure returns (uint256) {
        return a >= b ? a - b : b - a;
    }
}
