// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;
import {HonkVerifier} from "../src/Verifier.sol";

interface Vm { function readFileBinary(string calldata path) external view returns (bytes memory); }

/// @dev Synthetic verifier experiment only. This is not a Convene verifier.
contract ExperimentalVerifierTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    HonkVerifier verifier;
    bytes proof;
    bytes32[] inputs;
    function setUp() public {
        verifier = new HonkVerifier();
        proof = vm.readFileBinary("./fixtures/proof");
        bytes memory encoded = vm.readFileBinary("./fixtures/public_inputs");
        require(encoded.length == 160, "unexpected public input size");
        inputs = new bytes32[](5);
        for (uint256 i; i < 5; ++i) {
            bytes32 word;
            assembly { word := mload(add(add(encoded, 32), mul(i, 32))) }
            inputs[i] = word;
        }
    }
    function testValidSyntheticProof() public view {
        require(verifier.verify(proof, inputs), "valid proof rejected");
    }
    function testEachChangedPublicInputFails() public view {
        for (uint256 i; i < inputs.length; ++i) {
            bytes32[] memory changed = inputs;
            changed[i] = bytes32(uint256(changed[i]) + 1);
            (bool ok, bytes memory data) = address(verifier).staticcall(abi.encodeWithSignature("verify(bytes,bytes32[])", proof, changed));
            require(!ok || data.length != 32 || !abi.decode(data, (bool)), "changed input accepted");
        }
    }
    function testChangedProofFails() public view {
        bytes memory changed = proof;
        changed[0] = bytes1(uint8(changed[0]) ^ 1);
        (bool ok, bytes memory data) = address(verifier).staticcall(abi.encodeWithSignature("verify(bytes,bytes32[])", changed, inputs));
        require(!ok || data.length != 32 || !abi.decode(data, (bool)), "changed proof accepted");
    }
}
