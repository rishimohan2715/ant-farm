// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

library Pairing {
    struct G1Point {
        uint256 X;
        uint256 Y;
    }

    struct G2Point {
        uint256[2] X;
        uint256[2] Y;
    }

    function P1() internal pure returns (G1Point memory) {
        return G1Point(1, 2);
    }

    function P2() internal pure returns (G2Point memory) {
        return
            G2Point(
                [
                    uint256(11559732032986387107991004021392285783925812861821192530917403151452391805634),
                    uint256(8507063660002136740573706823802167176814190014436607939611435320637857681546)
                ],
                [
                    uint256(4082367875863433681332203403145435568316851327593401208105741076214120093531),
                    uint256(8495653923123431417604973247489272438418190587263600148770280649306958101930)
                ]
            );
    }

    function negate(G1Point memory p) internal pure returns (G1Point memory) {
        if (p.X == 0 && p.Y == 0) {
            return G1Point(0, 0);
        }
        return G1Point(p.X, q_mod() - (p.Y % q_mod()));
    }

    function q_mod() internal pure returns (uint256) {
        return 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    }

    function addition(G1Point memory p1, G1Point memory p2) internal view returns (G1Point memory r) {
        uint256[4] memory input;
        input[0] = p1.X;
        input[1] = p1.Y;
        input[2] = p2.X;
        input[3] = p2.Y;
        bool success;
        assembly {
            success := staticcall(gas(), 6, input, 0x80, r, 0x40)
        }
        require(success, "pairing-add-failed");
    }

    function scalar_mul(G1Point memory p, uint256 s) internal view returns (G1Point memory r) {
        uint256[3] memory input;
        input[0] = p.X;
        input[1] = p.Y;
        input[2] = s;
        bool success;
        assembly {
            success := staticcall(gas(), 7, input, 0x60, r, 0x40)
        }
        require(success, "pairing-mul-failed");
    }

    function pairing(G1Point[] memory p1, G2Point[] memory p2) internal view returns (bool) {
        require(p1.length == p2.length, "pairing-length-mismatch");

        uint256 elements = p1.length;
        uint256 inputSize = elements * 6;
        uint256[] memory input = new uint256[](inputSize);

        for (uint256 i = 0; i < elements; i++) {
            uint256 offset = i * 6;
            input[offset + 0] = p1[i].X;
            input[offset + 1] = p1[i].Y;
            input[offset + 2] = p2[i].X[0];
            input[offset + 3] = p2[i].X[1];
            input[offset + 4] = p2[i].Y[0];
            input[offset + 5] = p2[i].Y[1];
        }

        uint256[1] memory out;
        bool success;
        assembly {
            success := staticcall(gas(), 8, add(input, 0x20), mul(inputSize, 0x20), out, 0x20)
        }
        require(success, "pairing-op-failed");
        return out[0] != 0;
    }
}

contract Groth16PathVerifier {
    using Pairing for *;

    uint256 private constant SNARK_SCALAR_FIELD =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;

    struct VerifyingKey {
        Pairing.G1Point alfa1;
        Pairing.G2Point beta2;
        Pairing.G2Point gamma2;
        Pairing.G2Point delta2;
        Pairing.G1Point[] ic;
    }

    address public immutable owner;
    VerifyingKey private vk;

    error Unauthorized();
    error InvalidICLength();
    error InvalidPublicInput();

    event VerificationKeyUpdated(uint256 icLength);

    constructor(
        uint256[2] memory alfa1,
        uint256[2][2] memory beta2,
        uint256[2][2] memory gamma2,
        uint256[2][2] memory delta2,
        uint256[2][] memory ic
    ) {
        owner = msg.sender;
        _setVerificationKey(alfa1, beta2, gamma2, delta2, ic);
    }

    function setVerificationKey(
        uint256[2] calldata alfa1,
        uint256[2][2] calldata beta2,
        uint256[2][2] calldata gamma2,
        uint256[2][2] calldata delta2,
        uint256[2][] calldata ic
    ) external {
        if (msg.sender != owner) revert Unauthorized();
        _setVerificationKey(alfa1, beta2, gamma2, delta2, ic);
    }

    function verifyProof(
        uint256[2] calldata a,
        uint256[2][2] calldata b,
        uint256[2] calldata c,
        uint256[2] calldata input
    ) external view returns (bool) {
        if (vk.ic.length != input.length + 1) revert InvalidICLength();

        Pairing.G1Point memory vkX = Pairing.G1Point(0, 0);

        for (uint256 i = 0; i < input.length; i++) {
            if (input[i] >= SNARK_SCALAR_FIELD) revert InvalidPublicInput();
            vkX = Pairing.addition(vkX, Pairing.scalar_mul(vk.ic[i + 1], input[i]));
        }
        vkX = Pairing.addition(vkX, vk.ic[0]);

        Pairing.G1Point[] memory p1 = new Pairing.G1Point[](4);
        Pairing.G2Point[] memory p2 = new Pairing.G2Point[](4);

        p1[0] = Pairing.negate(Pairing.G1Point(a[0], a[1]));
        p2[0] = Pairing.G2Point([b[0][0], b[0][1]], [b[1][0], b[1][1]]);

        p1[1] = vk.alfa1;
        p2[1] = vk.beta2;

        p1[2] = vkX;
        p2[2] = vk.gamma2;

        p1[3] = Pairing.G1Point(c[0], c[1]);
        p2[3] = vk.delta2;

        return Pairing.pairing(p1, p2);
    }

    function _setVerificationKey(
        uint256[2] memory alfa1,
        uint256[2][2] memory beta2,
        uint256[2][2] memory gamma2,
        uint256[2][2] memory delta2,
        uint256[2][] memory ic
    ) private {
        if (ic.length < 2) revert InvalidICLength();

        delete vk.ic;

        vk.alfa1 = Pairing.G1Point(alfa1[0], alfa1[1]);
        vk.beta2 = Pairing.G2Point([beta2[0][0], beta2[0][1]], [beta2[1][0], beta2[1][1]]);
        vk.gamma2 = Pairing.G2Point([gamma2[0][0], gamma2[0][1]], [gamma2[1][0], gamma2[1][1]]);
        vk.delta2 = Pairing.G2Point([delta2[0][0], delta2[0][1]], [delta2[1][0], delta2[1][1]]);

        for (uint256 i = 0; i < ic.length; i++) {
            vk.ic.push(Pairing.G1Point(ic[i][0], ic[i][1]));
        }

        emit VerificationKeyUpdated(ic.length);
    }
}
