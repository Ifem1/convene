// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

// Run from the pinned official example tree; all writes and funds are fork-only.
import {MintLauncherFork} from "test/launcher/MintLauncher.fork.t.sol";
import {MintLauncher, MintConfig} from "src/launcher/MintLauncher.sol";
import {MintLauncherFactory} from "src/launcher/MintLauncherFactory.sol";
import {ForkAddresses} from "test/ForkAddresses.sol";
import {console2} from "forge-std/console2.sol";

contract FactoryGateBSCTestExperiment is MintLauncherFork {
    function _addrs() internal pure override returns (ForkAddresses.Addrs memory) {
        return ForkAddresses.bscTest();
    }

    function test_unenabledFactoryCreationAndPausedLaunch() public {
        MintLauncherFactory factory = new MintLauncherFactory(portalAddr, guardian);
        (bool enabled, uint16 multiplier) = portal.launcherFactoryMultiplier(address(factory));
        console2.log("fork block", block.number);
        console2.log("factory enabled", enabled);
        console2.log("factory multiplier", uint256(multiplier));
        assertFalse(enabled, "experiment requires a disabled factory");
        assertTrue(_paused(), "fork fixture must pause creation");
        MintConfig memory config = _mintConfig("gate-observation");
        uint256 fee = portal.SALT_LOCK_FEE();
        vm.prank(creator, creator);
        address launcherAddress = portal.newLauncher{value: fee}(address(factory), abi.encode(config));
        console2.log("newLauncher returned", launcherAddress);
        assertEq(portal.getLauncher(launcherAddress).launcherFactory, address(factory));
        vm.prank(alice, alice);
        (bool succeeded, bytes memory returnData) = launcherAddress.call{value: 10 ether}(
            abi.encodeCall(MintLauncher.contribute, ())
        );
        console2.log("contribution succeeded", succeeded);
        console2.logBytes(returnData);
        console2.log("launcher launched", MintLauncher(payable(launcherAddress)).launched());
    }
}
