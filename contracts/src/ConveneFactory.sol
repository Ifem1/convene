// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;
import {ILauncherFactory} from "./flap/ILauncher.sol";
import {LauncherDataSchema, FieldDescriptor} from "./flap/IVaultSchemas.sol";
import {LibClone} from "solady/utils/LibClone.sol";
import {Convene, Verifier, IPoseidon2} from "./Convene.sol";
import {PORTAL, Policy} from "./Partner.sol";

contract ConveneFactory is ILauncherFactory {
    address public immutable implementation;
    IPoseidon2 public immutable hasher;
    Verifier[6] public suite;
    address public immutable legacy;
    address public immutable trustee;
    bytes32 public immutable legacyCodeHash;

    constructor(IPoseidon2 hash, Verifier[6] memory verifiers, address asset, address authority) {
        require((asset == address(0) && authority == address(0)) || (asset.code.length > 0 && authority != address(0)));
        legacy = asset;
        trustee = authority;
        legacyCodeHash = asset.codehash;
        require(block.chainid == 97 && address(hash).code.length > 0);
        for (uint256 i; i < 6; i++) require(address(verifiers[i]).code.length > 0);
        implementation = address(new Convene());
        hasher = hash;
        suite = verifiers;
    }

    function factorySpecVersion() external pure returns (string memory) {
        return "lf-v1";
    }

    function upgradeVaultImplementation(address) external pure {
        revert("Immutable launcher");
    }

    function newLauncher(address creator, bytes calldata data) external payable returns (address launcher) {
        require(msg.sender == address(PORTAL) && block.chainid == 97 && msg.value == 0);
        Policy memory c = abi.decode(data, (Policy));
        if (c.legacy != address(0)) {
            require(c.legacy == legacy && c.trustee == trustee && legacy.codehash == legacyCodeHash);
        }
        launcher = LibClone.clone(implementation);
        Convene(launcher).initialize(creator, data, hasher, suite);
    }

    function launcherDataSchema() external pure returns (LauncherDataSchema memory s) {
        s.description =
        "Convene v1. Native quote, optional fixed legacy unit locked on success. No creator buy or salt fee.";
        string[18] memory names = [
            "name",
            "symbol",
            "meta",
            "salt",
            "issuer",
            "legacy",
            "trustee",
            "unit",
            "legacyUnit",
            "allocation",
            "conversion",
            "floor",
            "enrollment",
            "cutoff",
            "window",
            "minima",
            "batch",
            "authority"
        ];
        string[18] memory types = [
            "string",
            "string",
            "string",
            "bytes32",
            "address",
            "address",
            "address",
            "uint128",
            "uint128",
            "uint128",
            "uint128",
            "uint128",
            "uint64",
            "uint64",
            "uint32",
            "uint8[4]",
            "uint8",
            "bytes32"
        ];
        s.fields = new FieldDescriptor[](18);
        for (uint256 i; i < 18; i++) s.fields[i] = FieldDescriptor(names[i], types[i], names[i], 0);
    }
}
