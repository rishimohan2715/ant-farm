// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AntJudge} from "src/AntJudge.sol";

interface Vm {
    function roll(uint256 newHeight) external;
}

contract AntJudgeTest {
    address private constant VM_ADDRESS = address(uint160(uint256(keccak256("hevm cheat code"))));
    Vm private constant vm = Vm(VM_ADDRESS);

    function testVerifyPathValidAndRewards() public {
        AntJudge judge = _deployThreeFoodJudge();

        uint256[] memory x = new uint256[](101);
        uint256[] memory y = new uint256[](101);

        uint256 idx = 0;
        x[idx] = 0;
        y[idx] = 0;

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 0;
        }

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = 10;
            y[idx] = i;
        }

        for (uint256 i = 11; i <= 30; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 10;
        }

        for (uint256 i = 11; i <= 35; i++) {
            idx++;
            x[idx] = 30;
            y[idx] = i;
        }

        for (uint256 i = 31; i <= 50; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 35;
        }

        for (uint256 i = 36; i <= 50; i++) {
            idx++;
            x[idx] = 50;
            y[idx] = i;
        }

        require(idx == 100, "path fixture length mismatch");

        (uint256 distance, uint256 reward) = judge.verifyPath(x, y);

        require(distance == 100, "distance mismatch");
        require(reward == 1e16, "reward mismatch");
        require(judge.pheromoneBalance(address(this)) == reward, "balance mismatch");
    }

    function testVerifyPathRevertsOnDiscontinuousStep() public {
        AntJudge judge = _deployThreeFoodJudge();

        uint256[] memory x = new uint256[](4);
        uint256[] memory y = new uint256[](4);

        x[0] = 0;
        y[0] = 0;

        x[1] = 1;
        y[1] = 0;

        x[2] = 3;
        y[2] = 0;

        x[3] = 10;
        y[3] = 10;

        (bool ok, bytes memory data) = address(judge).call(
            abi.encodeWithSelector(judge.verifyPath.selector, x, y)
        );

        require(!ok, "expected revert");
        bytes4 selector = _selector(data);
        require(selector == AntJudge.DiscontinuousStep.selector, "wrong revert selector");
    }

    function testVerifyPathRevertsWhenFoodMissed() public {
        AntJudge judge = _deployThreeFoodJudge();

        uint256[] memory x = new uint256[](3);
        uint256[] memory y = new uint256[](3);

        x[0] = 0;
        y[0] = 0;

        x[1] = 1;
        y[1] = 0;

        x[2] = 2;
        y[2] = 0;

        (bool ok, bytes memory data) = address(judge).call(
            abi.encodeWithSelector(judge.verifyPath.selector, x, y)
        );

        require(!ok, "expected revert");
        bytes4 selector = _selector(data);
        require(selector == AntJudge.FoodSourceMissed.selector, "wrong revert selector");
    }

    function testShorterDistanceGivesHigherReward() public {
        uint256[] memory foodX = new uint256[](1);
        uint256[] memory foodY = new uint256[](1);
        foodX[0] = 1;
        foodY[0] = 0;

        AntJudge judge = new AntJudge(foodX, foodY, 10);

        uint256[] memory shortX = new uint256[](2);
        uint256[] memory shortY = new uint256[](2);
        shortX[0] = 0;
        shortY[0] = 0;
        shortX[1] = 1;
        shortY[1] = 0;

        uint256[] memory longX = new uint256[](4);
        uint256[] memory longY = new uint256[](4);
        longX[0] = 0;
        longY[0] = 0;
        longX[1] = 1;
        longY[1] = 0;
        longX[2] = 0;
        longY[2] = 0;
        longX[3] = 1;
        longY[3] = 0;

        (, uint256 shortReward) = judge.verifyPath(shortX, shortY);
        (, uint256 longReward) = judge.verifyPath(longX, longY);

        require(shortReward > longReward, "short path should reward more");
    }

    function testVerifyPathWithZKValidProof() public {
        AntJudge judge = _deployThreeFoodJudge();

        uint256[] memory x = new uint256[](101);
        uint256[] memory y = new uint256[](101);

        uint256 idx = 0;
        x[idx] = 0;
        y[idx] = 0;

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 0;
        }

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = 10;
            y[idx] = i;
        }

        for (uint256 i = 11; i <= 30; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 10;
        }

        for (uint256 i = 11; i <= 35; i++) {
            idx++;
            x[idx] = 30;
            y[idx] = i;
        }

        for (uint256 i = 31; i <= 50; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 35;
        }

        for (uint256 i = 36; i <= 50; i++) {
            idx++;
            x[idx] = 50;
            y[idx] = i;
        }

        require(idx == 100, "path fixture length mismatch");

        // Compute the ZK proof
        bytes32 salt = keccak256(abi.encodePacked("test-salt-123"));
        bytes32 zkProof = _pathHash(x, y, salt);

        (uint256 distance, uint256 reward) = judge.verifyPathWithZK(x, y, zkProof, salt);

        require(distance == 100, "distance mismatch");
        require(reward == 1e16, "reward mismatch");
        require(judge.pheromoneBalance(address(this)) == reward, "balance mismatch");
    }

    function testVerifyPathWithZKRevertsOnInvalidProof() public {
        AntJudge judge = _deployThreeFoodJudge();

        uint256[] memory x = new uint256[](101);
        uint256[] memory y = new uint256[](101);

        uint256 idx = 0;
        x[idx] = 0;
        y[idx] = 0;

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 0;
        }

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = 10;
            y[idx] = i;
        }

        for (uint256 i = 11; i <= 30; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 10;
        }

        for (uint256 i = 11; i <= 35; i++) {
            idx++;
            x[idx] = 30;
            y[idx] = i;
        }

        for (uint256 i = 31; i <= 50; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 35;
        }

        for (uint256 i = 36; i <= 50; i++) {
            idx++;
            x[idx] = 50;
            y[idx] = i;
        }

        require(idx == 100, "path fixture length mismatch");

        // Use a wrong proof
        bytes32 wrongProof = keccak256(abi.encodePacked("wrong-proof-data"));

        bytes32 salt = keccak256(abi.encodePacked("test-salt-123"));
        (bool ok, bytes memory data) = address(judge).call(
            abi.encodeWithSelector(judge.verifyPathWithZK.selector, x, y, wrongProof, salt)
        );

        require(!ok, "expected revert");
        bytes4 selector = _selector(data);
        require(selector == AntJudge.InvalidZKProof.selector, "wrong revert selector");
    }

    function testVerifyPathWithZKRevertsOnProofReuse() public {
        AntJudge judge = _deployThreeFoodJudge();

        uint256[] memory x = new uint256[](101);
        uint256[] memory y = new uint256[](101);

        uint256 idx = 0;
        x[idx] = 0;
        y[idx] = 0;

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 0;
        }

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = 10;
            y[idx] = i;
        }

        for (uint256 i = 11; i <= 30; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 10;
        }

        for (uint256 i = 11; i <= 35; i++) {
            idx++;
            x[idx] = 30;
            y[idx] = i;
        }

        for (uint256 i = 31; i <= 50; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 35;
        }

        for (uint256 i = 36; i <= 50; i++) {
            idx++;
            x[idx] = 50;
            y[idx] = i;
        }

        require(idx == 100, "path fixture length mismatch");

        bytes32 salt = keccak256(abi.encodePacked("test-salt-123"));
        bytes32 zkProof = _pathHash(x, y, salt);

        // First call succeeds
        judge.verifyPathWithZK(x, y, zkProof, salt);

        // Second call with same proof should fail
        (bool ok, bytes memory data) = address(judge).call(
            abi.encodeWithSelector(judge.verifyPathWithZK.selector, x, y, zkProof, salt)
        );

        require(!ok, "expected revert on second call");
        bytes4 selector = _selector(data);
        require(selector == AntJudge.ProofAlreadyUsed.selector, "wrong revert selector");
    }

    function testVerifyCommittedPathWithZKValidProof() public {
        AntJudge judge = _deployThreeFoodJudge();

        (uint256[] memory x, uint256[] memory y) = _validThreeFoodPath();
        bytes32 salt = keccak256(abi.encodePacked("test-salt-commit"));
        bytes32 pathHash = _pathHash(x, y, salt);

        judge.commitPath(pathHash);
        uint256 commitBlock = block.number;

        vm.roll(block.number + 1);

        bytes32 challenge = keccak256(abi.encodePacked(address(this), commitBlock, blockhash(commitBlock)));
        bytes32 zkProof = keccak256(abi.encodePacked(pathHash, challenge));

        (uint256 distance, uint256 reward) = judge.verifyCommittedPathWithZK(x, y, zkProof, salt);

        require(distance == 100, "distance mismatch");
        require(reward == 1e16, "reward mismatch");
    }

    function testVerifyCommittedPathWithZKRevertsOnPathMismatch() public {
        AntJudge judge = _deployThreeFoodJudge();

        (uint256[] memory x, uint256[] memory y) = _validThreeFoodPath();
        bytes32 committedSalt = keccak256(abi.encodePacked("committed-salt"));
        bytes32 revealSalt = keccak256(abi.encodePacked("different-reveal-salt"));

        bytes32 committedPathHash = _pathHash(x, y, committedSalt);
        judge.commitPath(committedPathHash);
        uint256 commitBlock = block.number;

        vm.roll(block.number + 1);

        bytes32 challenge = keccak256(abi.encodePacked(address(this), commitBlock, blockhash(commitBlock)));
        bytes32 fakeProof = keccak256(abi.encodePacked(committedPathHash, challenge));

        (bool ok, bytes memory data) = address(judge).call(
            abi.encodeWithSelector(judge.verifyCommittedPathWithZK.selector, x, y, fakeProof, revealSalt)
        );

        require(!ok, "expected revert");
        bytes4 selector = _selector(data);
        require(selector == AntJudge.CommitPathMismatch.selector, "wrong revert selector");
    }

    function _deployThreeFoodJudge() private returns (AntJudge) {
        uint256[] memory foodX = new uint256[](3);
        uint256[] memory foodY = new uint256[](3);

        foodX[0] = 10;
        foodY[0] = 10;

        foodX[1] = 30;
        foodY[1] = 35;

        foodX[2] = 50;
        foodY[2] = 50;

        return new AntJudge(foodX, foodY, 300);
    }

    function _validThreeFoodPath() private pure returns (uint256[] memory x, uint256[] memory y) {
        x = new uint256[](101);
        y = new uint256[](101);

        uint256 idx = 0;
        x[idx] = 0;
        y[idx] = 0;

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 0;
        }

        for (uint256 i = 1; i <= 10; i++) {
            idx++;
            x[idx] = 10;
            y[idx] = i;
        }

        for (uint256 i = 11; i <= 30; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 10;
        }

        for (uint256 i = 11; i <= 35; i++) {
            idx++;
            x[idx] = 30;
            y[idx] = i;
        }

        for (uint256 i = 31; i <= 50; i++) {
            idx++;
            x[idx] = i;
            y[idx] = 35;
        }

        for (uint256 i = 36; i <= 50; i++) {
            idx++;
            x[idx] = 50;
            y[idx] = i;
        }

        require(idx == 100, "path fixture length mismatch");
    }

    function _selector(bytes memory revertData) private pure returns (bytes4) {
        require(revertData.length >= 4, "revert data too short");
        bytes4 selector;
        assembly {
            selector := mload(add(revertData, 32))
        }
        return selector;
    }

    function _pathHash(uint256[] memory x, uint256[] memory y, bytes32 salt) private pure returns (bytes32) {
        return keccak256(abi.encodePacked(x, y, salt));
    }
}
