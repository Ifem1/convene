fn main(policy: pub Field, bucket: pub u8, tree: pub Field, marker: pub Field,
        asset: pub Field, amount: pub u128, recipient: pub Field, fee: pub u128, expiry: pub u64,
        secret: Field, blind: Field, path: [Field; 4], index: u8) {
    assert((amount != 0) & (recipient != 0) & (fee == 0) & (expiry != 0));
    assert((asset == 0) == (bucket == 0));
    common::funding(policy, bucket, secret, blind, path, index, tree, marker);
}
