// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ConveneFactory} from "../src/ConveneFactory.sol";
import {Convene, Verifier, IPoseidon2} from "../src/Convene.sol";
import {PORTAL, Token, F, Policy} from "../src/Partner.sol";
import {Poseidon2Yul_BN254} from "poseidon2-evm/src/bn254/yul/Poseidon2Yul.sol";
import {HonkVerifier as Enrollment} from "../src/generated/enroll.sol";
import {HonkVerifier as Consent} from "../src/generated/consent.sol";
import {HonkVerifier as Decision} from "../src/generated/decision.sol";
import {HonkVerifier as Reclaim} from "../src/generated/reclaim.sol";
import {HonkVerifier as Redeem} from "../src/generated/redeem.sol";
import {HonkVerifier as Disclose} from "../src/generated/disclose.sol";

interface Vm {
    function readFileBinary(string calldata) external view returns (bytes memory);
    function toString(uint256) external pure returns (string memory);
    function deal(address, uint256) external;
    function prank(address, address) external;
    function warp(uint256) external;
    function expectRevert() external;
    function etch(address account, bytes calldata code) external;
}

interface Wrapped is Token {
    function deposit() external payable;
    function approve(address, uint256) external returns (bool);
}

abstract contract Fixtures {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    Verifier[6] suite;

    function install() internal {
        suite = [
            Verifier(address(new Enrollment())),
            Verifier(address(new Consent())),
            Verifier(address(new Decision())),
            Verifier(address(new Reclaim())),
            Verifier(address(new Redeem())),
            Verifier(address(new Disclose()))
        ];
    }

    function file(string memory name) internal view returns (bytes memory) {
        return vm.readFileBinary(string.concat("fixtures/", name));
    }

    function evidence(string memory name) internal view returns (Convene.Evidence memory e) {
        bytes memory inputs = file(string.concat(name, ".pub"));
        e.inputs = abi.decode(abi.encodePacked(uint256(32), inputs.length / 32, inputs), (uint256[]));
        e.proof = file(string.concat(name, ".proof"));
    }
}

contract VerifierTest is Fixtures {
    event Measurement(string relation, uint256 gas);

    function setUp() public {
        install();
    }

    function testFuzzChangedRedemptionField(uint8 fieldIndex, bytes32 delta) public view {
        Convene.Evidence memory e = evidence("launch5");
        bytes32[] memory a = new bytes32[](e.inputs.length);
        for (uint256 j; j < a.length; j++) a[j] = bytes32(e.inputs[j]);
        uint256 i = uint256(fieldIndex) % a.length;
        a[i] = bytes32(addmod(uint256(a[i]), 1 + uint256(delta) % (F - 1), F));
        _reject(suite[4], e.proof, a);
    }

    function testScopedDisclosureProof() public view {
        Convene.Evidence memory e = evidence("scoped-disclosure");
        bytes32[] memory a = new bytes32[](e.inputs.length);
        for (uint256 i; i < a.length; i++) a[i] = bytes32(e.inputs[i]);
        require(suite[5].verify(e.proof, a));
        a[5] = bytes32(uint256(a[5]) ^ 1);
        _reject(suite[5], e.proof, a);
    }
    function testBrowserProof() public view {
        Convene.Evidence memory e = evidence("browser");
        bytes32[] memory a = new bytes32[](e.inputs.length);
        for (uint256 j; j < a.length; j++) a[j] = bytes32(e.inputs[j]);
        require(suite[2].verify(e.proof, a));
    }

    function testPublicFieldMutations() public {
        string[6] memory names = ["enroll0", "consent", "d0-0", "reclaim", "launch0", "disclose"];
        for (uint256 i; i < 6; i++) {
            Convene.Evidence memory e = evidence(names[i]);
            bytes32[] memory a = new bytes32[](e.inputs.length);
            for (uint256 j; j < a.length; j++) a[j] = bytes32(e.inputs[j]);
            uint256 start = gasleft();
            require(suite[i].verify(e.proof, a));
            emit Measurement(names[i], start - gasleft());
            for (uint256 j; j < a.length; j++) {
                a[j] ^= bytes32(uint256(1));
                _reject(suite[i], e.proof, a);
                a[j] ^= bytes32(uint256(1));
            }
            e.proof[512] ^= bytes1(0x01);
            _reject(suite[i], e.proof, a);
        }
    }

    function _reject(Verifier v, bytes memory proof, bytes32[] memory a) private view {
        (bool ok, bytes memory ret) = address(v).staticcall(abi.encodeCall(Verifier.verify, (proof, a)));
        require(!ok || !abi.decode(ret, (bool)), "bad proof accepted");
    }
}

abstract contract RoundFork is Fixtures {
    Wrapped constant legacy = Wrapped(0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd);
    address constant issuer = address(0xabc123);
    address constant creator = address(0xabc124);
    address constant deployer = address(0xabc125);
    uint256 constant cutoff = 2_000_000_000;
    Convene round;
    ConveneFactory factory;
    event Measurement(string name, uint256 gas);
    event ForkResult(
        address factory, address launcher, address token, address pool, uint256 quote, uint256 reserve, uint256 locked
    );

    function initializeRound(string memory variant) internal {
        emit Measurement("fork block", block.number);
        require(block.chainid == 97 && address(PORTAL).code.length > 0, "chain 97 fork required");
        install();
        IPoseidon2 hasher = IPoseidon2(address(new Poseidon2Yul_BN254()));
        vm.prank(deployer, deployer);
        factory = new ConveneFactory(hasher, suite, address(legacy), creator);
        bytes memory data = file(string.concat(variant, "policy"));
        Policy memory fixturePolicy = abi.decode(data, (Policy));
        uint256 unit = fixturePolicy.unit;
        uint256 legacyUnit = fixturePolicy.legacyUnit;
        vm.prank(creator, creator);
        round = Convene(PORTAL.newLauncher(address(factory), data));
        require(PORTAL.getLauncher(address(round)).launcherFactory == address(factory));
        vm.prank(creator, creator);
        round.attestLegacy(bytes32(uint256(42)));
        uint256[11] memory leaves = abi.decode(file(string.concat(variant, "deposits")), (uint256[11]));
        vm.prank(issuer, issuer);
        round.publishRoot(leaves[0]);
        for (uint256 i; i < 10; i++) {
            if (keccak256(bytes(variant)) == keccak256(bytes("micro")) && i == 9) continue;
            address participant = address(uint160(0xabc300 + i));
            vm.deal(participant, 2 ether);
            if (i >= 5 && i < 8) {
                vm.prank(participant, participant);
                legacy.deposit{value: legacyUnit}();
                vm.prank(participant, participant);
                require(legacy.approve(address(round), legacyUnit));
                vm.prank(participant, participant);
                round.deposit(1, leaves[i + 1]);
            } else {
                vm.prank(participant, participant);
                round.deposit{value: unit}(0, leaves[i + 1]);
            }
        }
        require(address(round).balance == (keccak256(bytes(variant)) == keccak256(bytes("micro")) ? 6 : 7) * unit && legacy.balanceOf(address(round)) == 3 * legacyUnit);
        vm.warp(cutoff - 2000);
    }

    function _enroll(string memory prefix, uint256 count) internal {
        for (uint256 i; i < count; i++) round.enroll(evidence(string.concat(prefix, "enroll", vm.toString(i))));
    }
}

contract EconomicsForkTest is RoundFork {
    event Observed(uint256 blockNumber, uint256 quote, address token, address pool, bytes reason);

    function checkFloor(string memory variant, bool expected) internal {
        initializeRound(variant);
        _enroll(variant, 8);
        round.substitute(evidence(string.concat(variant, "replace")), evidence(string.concat(variant, "consent")));
        vm.warp(cutoff);
        round.freeze();
        for (uint256 i; i < 8; i++) round.submitDecision(evidence(string.concat(variant, "d0-", vm.toString(i))));
        require(round.phase() == Convene.Phase.Cleared);
        (bool ok, bytes memory reason) =
            address(round).call(abi.encodeCall(Convene.executeLaunch, (round.policy(), round.frozen(), uint256(255))));
        emit Observed(block.number, round.acceptedQuote(), round.token(), round.pool(), reason);
        require(ok == expected);
        if (!ok) {
            require(bytes4(reason) == bytes4(keccak256("LaunchLiquidityTooLow(uint256,uint256)")));
            require(round.phase() == Convene.Phase.Cleared && round.legacyLocked() == 0);
        } else {
            require(round.phase() == Convene.Phase.Launched);
            if (keccak256(bytes(variant)) == keccak256(bytes("micro"))) {
                for (uint256 i; i < 9; i++) {
                    Convene.Evidence memory e = evidence(string.concat(variant, "launch", vm.toString(i)));
                    address recipient = address(uint160(e.inputs[7]));
                    address asset = address(uint160(e.inputs[5]));
                    uint256 beforeBalance = asset == address(0) ? recipient.balance : Token(asset).balanceOf(recipient);
                    round.redeem(e);
                    uint256 afterBalance = asset == address(0) ? recipient.balance : Token(asset).balanceOf(recipient);
                    require(afterBalance == beforeBalance + e.inputs[6]);
                    vm.expectRevert(); round.redeem(e);
                }
                require(round.principal(0) == 0 && round.principal(1) == 0 && round.remaining() == 0);
                require(legacy.balanceOf(address(round)) == 0.003 ether && address(round).balance == 0);
            }
        }
    }

    function testMicroLegacyMinimum() public {
        checkFloor("micro", true);
    }

    function testLeanMinimum() public {
        checkFloor("lean", true);
    }

    function testLeanBelowMinimum() public {
        checkFloor("leanbelow", false);
    }

    function testMinimum() public {
        checkFloor("floor", true);
    }

    function testBelowMinimum() public {
        checkFloor("below", false);
    }
}

contract ReentrantReceiver {
    bool public blocked;
    bytes private nested;

    function configure(bytes calldata data) external {
        nested = data;
    }

    receive() external payable {
        (bool ok, bytes memory reason) = msg.sender.call(nested);
        require(!ok && bytes4(reason) == Convene.Closed.selector);
        blocked = true;
    }
}

contract ProtocolForkTest is RoundFork {
    function setUp() public {
        initializeRound("");
    }

    function _replace() internal {
        _enroll("", 8);
        Convene.Evidence memory e = evidence("replace");
        Convene.Evidence memory c = evidence("consent");
        round.substitute(e, c);
        require(round.rotations() == 1 && round.size() == 8 && address(round).balance == 14 ether);
        vm.expectRevert();
        round.substitute(e, c);
        vm.warp(cutoff);
        round.freeze();
    }

    function _clear() internal {
        _replace();
        for (uint256 i = 8; i > 0; i--) round.submitDecision(evidence(string.concat("d0-", vm.toString(i - 1))));
        require(round.phase() == Convene.Phase.Cleared && round.mask() == 255);
    }

    function _redeemAll(string memory prefix) internal {
        for (uint256 i; i < 9; i++) {
            Convene.Evidence memory e = evidence(string.concat(prefix, vm.toString(i)));
            address recipient = address(uint160(e.inputs[7]));
            address asset = address(uint160(e.inputs[5]));
            uint256 beforeBalance = asset == address(0) ? recipient.balance : Token(asset).balanceOf(recipient);
            round.redeem(e);
            uint256 afterBalance = asset == address(0) ? recipient.balance : Token(asset).balanceOf(recipient);
            require(afterBalance == beforeBalance + e.inputs[6]);
            vm.expectRevert();
            round.redeem(e);
        }
        Convene.Evidence memory note = evidence("reclaim");
        round.reclaim(note);
        vm.expectRevert();
        round.reclaim(note);
        require(round.principal(0) == 0 && round.principal(1) == 0 && address(round).balance == 0);
    }

    function testIntegratedPortal() public {
        _clear();
        uint256 start = gasleft();
        round.executeLaunch(round.policy(), round.frozen(), 255);
        emit Measurement("launch", start - gasleft());
        emit ForkResult(
            address(factory),
            address(round),
            round.token(),
            round.pool(),
            round.acceptedQuote(),
            round.reserve(),
            round.legacyLocked()
        );
        require(
            round.phase() == Convene.Phase.Launched && round.legacyLocked() == 3 ether
                && round.remaining() == 500000 ether
        );
        uint256 p = round.policy();
        uint256 r = round.frozen();
        vm.expectRevert();
        round.executeLaunch(p, r, 255);
        _redeemAll("launch");
        require(
            round.remaining() == 0 && legacy.balanceOf(address(round)) == 3 ether
                && Token(round.token()).balanceOf(address(round)) == 0
        );
        Convene.Evidence memory disclosure = evidence("disclose");
        require(round.verifyDisclosure(disclosure, 101, 102, 103));
        vm.expectRevert();
        round.verifyDisclosure(disclosure, 101, 102, 104);
    }

    function testWithheldProofCancelAll() public {
        _replace();
        Convene.Evidence memory e = evidence("d0-0");
        round.submitDecision(e);
        vm.expectRevert();
        round.submitDecision(e);
        uint256 p = round.policy();
        uint256 r = round.frozen();
        vm.expectRevert();
        round.executeLaunch(p, r, 255);
        vm.expectRevert();
        round.cancelExpired();
        vm.warp(round.deadline());
        round.cancelExpired();
        require(round.phase() == Convene.Phase.Cancelled);
        _redeemAll("cancel");
        require(legacy.balanceOf(address(round)) == 0);
    }

    function testPortalRevertPreservesRefunds() public {
        _clear();
        address other = address(0xabcd22);
        uint256 fee = PORTAL.SALT_LOCK_FEE();
        vm.deal(other, fee);
        vm.prank(other, other);
        PORTAL.lockSalt{value: fee}(bytes32(uint256(0x16ce92b)), 0);
        uint256 p = round.policy();
        uint256 r = round.frozen();
        vm.expectRevert();
        round.executeLaunch(p, r, 255);
        require(round.phase() == Convene.Phase.Cleared && round.token() == address(0));
        require(address(round).balance == 14 ether && round.principal(1) == 3 ether && round.legacyLocked() == 0);
        vm.warp(round.deadline());
        vm.expectRevert();
        round.executeLaunch(p, r, 255);
        round.cancelExpired();
        _redeemAll("cancel");
    }

    function testEnrollmentAndCutoffRaces() public {
        Convene.Evidence memory first = evidence("enroll0");
        first.inputs[3] += F;
        vm.expectRevert();
        round.enroll(first);
        first.inputs[3] -= F;
        vm.expectRevert();
        round.publishRoot(1);
        vm.prank(issuer, issuer);
        round.publishRoot(1);
        vm.expectRevert();
        round.enroll(first);
        vm.prank(issuer, issuer);
        round.publishRoot(first.inputs[4]);
        _enroll("", 8);
        Convene.Evidence memory c = evidence("consent");
        Convene.Evidence memory e = evidence("replace");
        c.inputs[11]++;
        vm.expectRevert();
        round.substitute(e, c);
        require(!round.usedFunding(e.inputs[3]) && round.rotations() == 0);
        c.inputs[11]--;
        vm.warp(cutoff);
        round.freeze();
        vm.expectRevert();
        round.substitute(e, c);
        require(!round.usedFunding(e.inputs[3]));
        vm.prank(issuer, issuer);
        vm.expectRevert();
        round.publishRoot(1);
    }

    function testSnapshotAndRedirection() public {
        _replace();
        Convene.Evidence memory d = evidence("d0-0");
        for (uint256 i; i < 16; i++) {
            d.inputs[i] ^= 1;
            vm.expectRevert();
            round.submitDecision(d);
            d.inputs[i] ^= 1;
        }
        require(round.answered() == 0);
        vm.warp(round.deadline());
        round.cancelExpired();
        Convene.Evidence memory e = evidence("cancel5");
        e.inputs[7]++;
        vm.expectRevert();
        round.redeem(e);
        require(!round.spent(e.inputs[2]));
        e.inputs[7]--;
        round.redeem(e);
        Convene.Evidence memory claim = evidence("launch5");
        require(claim.inputs[2] == e.inputs[2]);
        vm.expectRevert();
        round.redeem(claim);
    }

    function testCreatorCannotSwapLegacyOrBypassPortal() public {
        bytes memory data = file("policy");
        vm.expectRevert();
        factory.newLauncher(creator, data);
        vm.expectRevert();
        factory.upgradeVaultImplementation(address(round));
        Policy memory c = abi.decode(data, (Policy));
        c.trustee = deployer;
        vm.expectRevert();
        PORTAL.newLauncher(address(factory), abi.encode(c));
        c.trustee = creator;
        c.legacy = address(round);
        vm.expectRevert();
        PORTAL.newLauncher(address(factory), abi.encode(c));
    }

    function testPausePreservesExits() public {
        _replace();
        vm.expectRevert();
        round.pause();
        vm.prank(creator, creator);
        round.pause();
        round.cancelExpired();
        _redeemAll("cancel");
    }

    function testPullPaymentIsolation() public {
        _replace();
        vm.warp(round.deadline());
        round.cancelExpired();
        Convene.Evidence memory e = evidence("cancel0");
        address recipient = address(uint160(e.inputs[7]));
        require(recipient.code.length == 0);
        vm.etch(recipient, hex"60006000fd");
        vm.expectRevert();
        round.redeem(e);
        require(!round.spent(e.inputs[2]) && round.principal(0) == 14 ether);
        round.redeem(evidence("cancel1"));
        require(round.principal(0) == 12 ether);
        vm.etch(recipient, type(ReentrantReceiver).runtimeCode);
        Convene.Evidence memory another = evidence("cancel2");
        ReentrantReceiver(payable(recipient)).configure(abi.encodeCall(Convene.redeem, (another)));
        round.redeem(e);
        require(!round.spent(another.inputs[2]));
        round.redeem(another);
        require(ReentrantReceiver(payable(recipient)).blocked() && round.principal(0) == 8 ether);
    }

    function testCascade() public {
        round.enroll(evidence("enroll0"));
        for (uint256 i = 1; i < 7; i++) round.enroll(evidence(string.concat("failenroll", vm.toString(i))));
        vm.warp(cutoff);
        round.freeze();
        for (uint256 i; i < 7; i++) round.submitDecision(evidence(string.concat("faild0-", vm.toString(i))));
        require(round.mask() == 125 && round.pass() == 1);
        for (uint256 i; i < 7; i++) {
            if (i != 1) round.submitDecision(evidence(string.concat("faild1-", vm.toString(i))));
        }
        require(round.mask() == 0 && round.phase() == Convene.Phase.Cancelled);
        for (uint256 i; i < 7; i++) round.redeem(evidence(string.concat("failedRefund", vm.toString(i))));
        Convene.Evidence memory spent = evidence("unused0");
        vm.expectRevert();
        round.reclaim(spent);
        round.reclaim(evidence("unused1"));
        round.reclaim(evidence("unused8"));
        round.reclaim(evidence("reclaim"));
        require(
            round.principal(0) == 0 && round.principal(1) == 0 && address(round).balance == 0
                && legacy.balanceOf(address(round)) == 0
        );
    }

    function testAll36Decisions() public {
        _enroll("worst", 8);
        vm.warp(cutoff);
        round.freeze();
        for (uint256 p; p < 8; p++) {
            require(round.mask() == (256 - (1 << p)));
            for (uint256 i = p; i < 8; i++) {
                Convene.Evidence memory e = evidence(string.concat("worstd", vm.toString(p), "-", vm.toString(i)));
                uint256 start = gasleft();
                round.submitDecision(e);
                emit Measurement("decision", start - gasleft());
            }
        }
        require(round.phase() == Convene.Phase.Cancelled && round.mask() == 0);
    }
}
