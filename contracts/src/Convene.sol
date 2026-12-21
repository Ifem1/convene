// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;
import {IPoseidon2} from "poseidon2-evm/src/IPoseidon2.sol";
import {IStrategy} from "./flap/IStrategy.sol";
import {PORTAL, Partner, Policy, Token, F} from "./Partner.sol";

interface Verifier {
    function verify(bytes calldata proof, bytes32[] calldata inputs) external view returns (bool);
}

contract Convene is IStrategy {
    enum Phase {
        Open,
        Frozen,
        Clearing,
        Cleared,
        Launched,
        Cancelled
    }

    struct Seat {
        uint256 role;
        uint256 bucket;
        uint256 revision;
        uint256 condition;
        uint256 owner;
        uint256 output;
    }

    struct Credit {
        uint256 bucket;
        uint256 output;
    }

    struct Evidence {
        uint256[] inputs;
        bytes proof;
    }

    Policy private rules;
    address public factory;
    address public creator;
    IPoseidon2 public hasher;
    Verifier[6] public verifiers;
    uint256 public policy;
    uint256 public issuerRoot;
    bool public approved;
    bool public paused;
    bool private busy;
    bool private launching;
    Phase public phase;
    uint256[16][2] public deposits;
    uint256[2] public deposited;
    uint256[2] public fundingRoot;
    mapping(uint256 => bool) public committed;
    mapping(uint256 => bool) public usedFunding;
    mapping(uint256 => bool) public usedCredential;
    mapping(uint256 => bool) public usedOwner;
    mapping(uint256 => bool) public usedOutput;
    mapping(uint256 => bool) public spent;
    Seat[8] public seats;
    Credit[8] public credits;
    uint256 public size;
    uint256 public rotations;
    bytes32 public registry;
    uint256 public frozen;
    uint256 public mask;
    uint256 public pass;
    uint256 public answered;
    uint256 public nextMask;
    uint256 public outcome;
    uint256 public acceptedQuote;
    uint256 public legacyLocked;
    uint128 public reserve;
    uint256 public remaining;
    uint256[2] public principal;
    address public token;
    address public pool;

    event Configured(uint256 policy, address creator, bytes data);
    event Attestation(uint256 root);
    event Deposit(uint256 bucket, uint256 leaf, uint256 root);
    event Registered(uint256 slot, Seat data, bytes32 registry);
    event Rotated(uint256 slot, uint256 revision, uint256 refund);
    event Snapshot(uint256 frozen, uint256 mask);
    event Decision(uint256 pass, uint256 slot, bool keep);
    event Transition(uint256 pass, uint256 previous, uint256 next);
    event Terminal(Phase phase, uint256 outcome, address token, address pool);
    event Paid(uint256 marker, address asset, address recipient, uint256 amount);

    error Invalid();
    error Closed();
    error BadProof();
    error Conflict();

    constructor() {
        factory = address(this);
    }
    modifier guarded() {
        if (busy || block.chainid != 97) revert Closed();
        busy = true;
        _;
        busy = false;
    }

    function initialize(address who, bytes calldata data, IPoseidon2 hash, Verifier[6] calldata suite)
        external
        guarded
    {
        if (factory != address(0) || who == address(0)) revert Invalid();
        factory = msg.sender;
        creator = who;
        hasher = hash;
        verifiers = suite;
        Policy memory c = abi.decode(data, (Policy));
        Partner.validate(c);
        require(keccak256(data) == keccak256(abi.encode(c)));
        rules = c;
        approved = c.legacy == address(0);
        policy = uint256(keccak256(abi.encode(block.chainid, address(this), uint256(1), keccak256(data), who))) % F;
        emit Configured(policy, who, data);
    }

    function config() external view returns (Policy memory) {
        return rules;
    }

    function description() external view returns (string memory) {
        return Partner.description(rules);
    }

    function attestLegacy(bytes32 authority) external guarded {
        require(msg.sender == rules.trustee && authority == rules.authority && block.timestamp < rules.enrollment);
        approved = true;
    }

    function publishRoot(uint256 root) external guarded {
        require(msg.sender == rules.issuer && root > 0 && root < F && block.timestamp < rules.cutoff);
        issuerRoot = root;
        emit Attestation(root);
    }

    function pause() external guarded {
        require(msg.sender == creator && phase < Phase.Launched);
        paused = true;
    }

    function _root(uint256[16] memory leaves) private view returns (uint256) {
        for (uint256 n = 8; n > 0; n /= 2) {
            for (uint256 i; i < n; i++) leaves[i] = hasher.hash_3(1, leaves[2 * i], leaves[2 * i + 1]);
        }
        return leaves[0];
    }

    function _unit(uint256 b) private view returns (uint256) {
        return b == 0 ? rules.unit : rules.legacyUnit;
    }

    function _asset(uint256 b) private view returns (address) {
        return b == 0 ? address(0) : rules.legacy;
    }

    function _allocation(uint256 b) private view returns (uint256) {
        return b == 0 ? rules.allocation : rules.conversion;
    }

    function deposit(uint256 bucket, uint256 leaf) external payable guarded {
        if (paused || !approved || issuerRoot == 0 || block.timestamp >= rules.enrollment || phase != Phase.Open) {
            revert Closed();
        }
        if (bucket > 1 || deposited[bucket] >= 16 || leaf == 0 || leaf >= F || committed[leaf]) revert Invalid();
        uint256 amount = _unit(bucket);
        require(amount != 0 && msg.value == (bucket == 0 ? amount : 0));
        committed[leaf] = true;
        if (bucket == 1) {
            Token asset = Token(rules.legacy);
            uint256 beforeBalance = asset.balanceOf(address(this));
            uint256 beforeSource = asset.balanceOf(msg.sender);
            require(asset.transferFrom(msg.sender, address(this), amount));
            require(
                asset.balanceOf(address(this)) == beforeBalance + amount
                    && asset.balanceOf(msg.sender) + amount == beforeSource
            );
        }
        principal[bucket] += amount;
        deposits[bucket][deposited[bucket]++] = leaf;
        fundingRoot[bucket] = _root(deposits[bucket]);
        emit Deposit(bucket, leaf, fundingRoot[bucket]);
    }

    function _check(uint256 kind, Evidence calldata e, uint256 length) private view {
        if (e.inputs.length != length) revert BadProof();
        bytes32[] memory words = new bytes32[](length);
        for (uint256 i; i < length; i++) {
            if (e.inputs[i] >= F) revert BadProof();
            words[i] = bytes32(e.inputs[i]);
        }
        if (!verifiers[kind].verify(e.proof, words)) revert BadProof();
    }

    function _funding(uint256[] calldata a) private {
        if (a[0] != policy || a[1] > 1 || a[2] == 0 || a[2] != fundingRoot[a[1]] || a[3] == 0 || usedFunding[a[3]]) {
            revert Conflict();
        }
        usedFunding[a[3]] = true;
    }

    function _register(Evidence calldata e, uint256 index, uint256 revision) private {
        if (paused || phase != Phase.Open || block.timestamp < rules.enrollment || block.timestamp >= rules.cutoff) {
            revert Closed();
        }
        uint256[] calldata a = e.inputs;
        if (a.length != 13 || a[8] != index || a[9] != revision || a[4] != issuerRoot || a[5] != rules.cutoff) revert Conflict();
        _funding(a);
        if (deposited[a[1]] < rules.batch || usedCredential[a[7]] || usedOwner[a[11]] || usedOutput[a[12]]) {
            revert Conflict();
        }
        _check(0, e, 13);
        usedCredential[a[7]] = true;
        usedOwner[a[11]] = true;
        usedOutput[a[12]] = true;
        seats[index] = Seat(a[6], a[1], revision, a[10], a[11], a[12]);
        registry = keccak256(
            abi.encode(registry, index, revision, a[6], a[1], a[10], a[11], a[12], a[7], a[3], issuerRoot)
        );
    }

    function enroll(Evidence calldata e) external guarded {
        if (size == 8) revert Closed();
        _register(e, size, 0);
        emit Registered(size, seats[size], registry);
        size++;
    }

    function substitute(Evidence calldata successor, Evidence calldata consent) external guarded {
        uint256[] calldata a = consent.inputs;
        if (
            a.length != 13 || a[0] != policy || a[1] >= size || rotations >= 8 || block.timestamp >= a[12]
                || a[12] > rules.cutoff
        ) revert Closed();
        uint256 i = a[1];
        Seat memory old = seats[i];
        if (
            a[2] != old.revision || a[3] != old.condition || a[4] != old.role || a[5] != old.bucket || a[6] != old.owner
                || a[7] != old.output
        ) revert Conflict();
        _register(successor, i, old.revision + 1);
        Seat memory fresh = seats[i];
        if (a[8] != fresh.owner || a[9] != fresh.output || a[10] != successor.inputs[3] || usedOutput[a[11]]) {
            revert Conflict();
        }
        if (fresh.role != old.role || fresh.bucket != old.bucket || fresh.condition != old.condition) revert Conflict();
        _check(1, consent, 13);
        usedOutput[a[11]] = true;
        credits[rotations++] = Credit(old.bucket, a[11]);
        registry = keccak256(abi.encode(registry, a[11]));
        emit Rotated(i, fresh.revision, a[11]);
        emit Registered(i, fresh, registry);
    }

    function freeze() external guarded {
        if (phase != Phase.Open || block.timestamp < rules.cutoff || block.timestamp >= deadline() || paused) {
            revert Closed();
        }
        frozen = uint256(keccak256(abi.encode(policy, registry, issuerRoot, fundingRoot, size))) % F;
        mask = (1 << size) - 1;
        phase = Phase.Frozen;
        emit Snapshot(frozen, mask);
        if (size == 0) _finish(false);
    }

    function deadline() public view returns (uint256) {
        return uint256(rules.cutoff) + (phase == Phase.Cleared ? 9 : pass + 1) * rules.window;
    }

    function aggregates()
        public
        view
        returns (uint256[4] memory counts, uint256 total, uint256 allocated, uint256 locked)
    {
        for (uint256 i; i < size; i++) {
            if (mask & (1 << i) != 0) {
                Seat storage s = seats[i];
                counts[s.role]++;
                if (s.bucket == 0) total += rules.unit;
                else locked += rules.legacyUnit;
                allocated += _allocation(s.bucket);
            }
        }
    }

    function submitDecision(Evidence calldata e) external guarded {
        if (paused || (phase != Phase.Frozen && phase != Phase.Clearing) || block.timestamp >= deadline()) revert Closed();
        uint256[] calldata a = e.inputs;
        if (
            a.length != 16 || a[0] != block.chainid || a[1] != uint160(address(this)) || a[2] != 1 || a[3] != policy
                || a[4] != frozen || a[5] != pass
        ) revert Conflict();
        if (a[6] != uint256(keccak256(abi.encode(frozen, pass, mask))) % F || a[12] >= size) revert Conflict();
        uint256 bit = 1 << a[12];
        Seat storage s = seats[a[12]];
        if (mask & bit == 0 || answered & bit != 0 || a[13] != s.revision || a[14] != s.condition) revert Conflict();
        (uint256[4] memory counts, uint256 total,,) = aggregates();
        for (uint256 i; i < 4; i++) if (a[7 + i] != counts[i]) revert Conflict();
        if (a[11] != total) revert Conflict();
        _check(2, e, 16);
        phase = Phase.Clearing;
        answered |= bit;
        if (a[15] == 1) nextMask |= bit;
        emit Decision(pass, a[12], a[15] == 1);
        if (answered == mask) _advance();
    }

    function _advance() private {
        emit Transition(pass, mask, nextMask);
        if (nextMask == 0) {
            mask = 0;
            _finish(false);
            return;
        }
        if (nextMask != mask) {
            mask = nextMask;
            nextMask = 0;
            answered = 0;
            pass++;
            return;
        }
        (uint256[4] memory counts, uint256 total, uint256 allocated,) = aggregates();
        bool ok =
            total >= rules.floor && total / rules.unit >= rules.batch && (counts[3] == 0 || counts[3] >= rules.batch);
        for (uint256 i; i < 4; i++) if (counts[i] < rules.minima[i]) ok = false;
        if (!ok) {
            _finish(false);
            return;
        }
        acceptedQuote = total;
        reserve = uint128(allocated);
        phase = Phase.Cleared;
    }

    function cancelExpired() external guarded {
        if (phase >= Phase.Launched || (!paused && block.timestamp < deadline())) revert Closed();
        _finish(false);
    }

    function executeLaunch(uint256 expectedPolicy, uint256 expectedFrozen, uint256 expectedMask) external guarded {
        if (paused || phase != Phase.Cleared || block.timestamp >= deadline()) revert Closed();
        require(expectedPolicy == policy && expectedFrozen == frozen && expectedMask == mask);
        (, uint256 total, uint256 allocated, uint256 locked) = aggregates();
        require(total == acceptedQuote && allocated == reserve);
        launching = true;
        (address actual, address pair) = Partner.launch(rules, creator, factory, total, reserve);
        require(token == actual && token != address(0));
        launching = false;
        pool = pair;
        principal[0] -= total;
        principal[1] -= locked;
        legacyLocked = locked;
        remaining = reserve;
        _finish(true);
    }

    function initializeDistribution(address asset, uint256 amount, bytes calldata, bytes32) external {
        if (
            msg.sender != address(PORTAL) || !launching || token != address(0) || asset == address(0)
                || amount != reserve
        ) {
            revert Invalid();
        }
        token = asset;
        require(
            Token(asset).balanceOf(address(this)) == 0 && Token(asset).transferFrom(msg.sender, address(this), amount)
        );
        require(Token(asset).balanceOf(address(this)) == amount);
        emit FlapDistributionInitialized(asset, amount);
    }

    function _finish(bool success) private {
        phase = success ? Phase.Launched : Phase.Cancelled;
        uint256[16] memory leaves;
        for (uint256 i; i < size; i++) {
            Seat storage s = seats[i];
            leaves[i] = hasher.hash_3(success && mask & (1 << i) != 0 ? 21 : 20, s.bucket, s.output);
        }
        for (uint256 i; i < rotations; i++) leaves[i + 8] = hasher.hash_3(20, credits[i].bucket, credits[i].output);
        outcome = _root(leaves);
        emit Terminal(phase, outcome, token, pool);
    }

    function reclaim(Evidence calldata e) external guarded {
        if (block.timestamp < rules.cutoff && phase != Phase.Cancelled) revert Closed();
        _check(3, e, 9);
        _funding(e.inputs);
        _pay(e.inputs, 4, e.inputs[1], false, e.inputs[3]);
    }

    function redeem(Evidence calldata e) external guarded {
        if (phase < Phase.Launched) revert Closed();
        uint256[] calldata a = e.inputs;
        if (
            a.length != 10 || a[0] != policy || a[1] != outcome || spent[a[2]] || (a[3] != 0 && phase != Phase.Launched)
        ) {
            revert Conflict();
        }
        _check(4, e, 10);
        spent[a[2]] = true;
        _pay(a, 5, a[4], a[3] == 1, a[2]);
    }

    function _pay(uint256[] calldata a, uint256 k, uint256 bucket, bool claim, uint256 marker) private {
        address asset = claim ? token : _asset(bucket);
        uint256 amount = claim ? _allocation(bucket) : _unit(bucket);
        address recipient = address(uint160(a[k + 2]));
        if (
            a[k] != uint160(asset) || a[k + 1] != amount || a[k + 2] != uint160(recipient) || recipient == address(this)
                || a[k + 3] != 0 || block.timestamp >= a[k + 4]
        ) revert Invalid();
        if (claim) remaining -= amount;
        else principal[bucket] -= amount;
        if (asset == address(0)) {
            (bool ok,) = recipient.call{value: amount}("");
            require(ok);
        } else {
            Token t = Token(asset);
            uint256 beforeBalance = t.balanceOf(address(this));
            uint256 beforeRecipient = t.balanceOf(recipient);
            require(t.transfer(recipient, amount));
            require(
                t.balanceOf(address(this)) + amount == beforeBalance
                    && t.balanceOf(recipient) == beforeRecipient + amount
            );
        }
        emit Paid(marker, asset, recipient, amount);
    }

    function verifyDisclosure(Evidence calldata e, uint256 audience, uint256 purpose, uint256 challenge)
        external
        view
        returns (bool)
    {
        uint256[] calldata a = e.inputs;
        if (
            phase < Phase.Launched || a.length != 8 || a[0] != policy || a[1] != outcome || a[4] != audience
                || a[5] != purpose || a[6] != challenge || block.timestamp >= a[7]
        ) revert Invalid();
        _check(5, e, 8);
        return true;
    }
}
