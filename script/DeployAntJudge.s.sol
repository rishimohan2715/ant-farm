// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AntJudge} from "src/AntJudge.sol";

interface Vm {
    function envUint(string calldata name) external returns (uint256);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

contract DeployAntJudge {
    address private constant VM_ADDRESS = address(uint160(uint256(keccak256("hevm cheat code"))));
    Vm private constant vm = Vm(VM_ADDRESS);

    function run() external returns (AntJudge deployed) {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");

        uint256[] memory foodX = new uint256[](3);
        uint256[] memory foodY = new uint256[](3);

        foodX[0] = 10;
        foodY[0] = 10;

        foodX[1] = 25;
        foodY[1] = 35;

        foodX[2] = 50;
        foodY[2] = 50;

        uint256 threshold = 300;

        vm.startBroadcast(deployerKey);
        deployed = new AntJudge(foodX, foodY, threshold);
        vm.stopBroadcast();
    }
}
