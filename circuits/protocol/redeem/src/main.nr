fn main(policy: pub Field, tree: pub Field, marker: pub Field, branch: pub u8, bucket: pub u8,
        asset: pub Field, amount: pub u128, recipient: pub Field, fee: pub u128, expiry: pub u64,
        owner_key: Field, terminal: Field, path: [Field; 4], index: u8) {
    assert((branch <= 1) & (bucket <= 1));
    assert((amount != 0) & (recipient != 0) & (fee == 0) & (expiry != 0));
    assert((asset != 0) | ((branch == 0) & (bucket == 0)));
    let output = common::entitlement(common::owner(policy, owner_key), terminal);
    let leaf = common::h(20 + branch as Field, bucket as Field, output);
    assert(common::root(leaf, path, index) == tree);
    assert(marker == common::h(14, policy, terminal));
}
