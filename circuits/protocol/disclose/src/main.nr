// Proves control of an entitlement at a snapshot. No spend marker.
fn main(policy: pub Field, tree: pub Field, branch: pub u8, bucket: pub u8,
        audience: pub Field, purpose: pub Field, challenge: pub Field, expiry: pub u64,
        owner_key: Field, terminal: Field, path: [Field; 4], index: u8) {
    assert((branch <= 1) & (bucket <= 1));
    assert((audience != 0) & (purpose != 0) & (challenge != 0) & (expiry != 0));
    let output = common::entitlement(common::owner(policy, owner_key), terminal);
    assert(common::root(common::h(20 + branch as Field, bucket as Field, output), path, index) == tree);
}
