// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AntJudge} from "src/AntJudge.sol";

interface Vm {
    function envUint(string calldata name) external returns (uint256);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

contract DeployMazeJudge {
    address private constant VM_ADDRESS = address(uint160(uint256(keccak256("hevm cheat code"))));
    Vm private constant vm = Vm(VM_ADDRESS);

    function run() external returns (AntJudge deployed) {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");

        uint256[] memory foodX = new uint256[](1);
        uint256[] memory foodY = new uint256[](1);

        foodX[0] = 13;
        foodY[0] = 13;

        uint256 threshold = 80;

        vm.startBroadcast(deployerKey);
        deployed = new AntJudge(foodX, foodY, threshold);
        vm.stopBroadcast();
    }
}
