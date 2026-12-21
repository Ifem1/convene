fn main(policy: pub Field, bucket: pub u8, tree: pub Field, marker: pub Field,
        issuer_root: pub Field, cutoff: pub u64, role: pub u8, unique: pub Field,
        slot: pub u8, revision: pub u8, condition: pub Field, owner_commit: pub Field,
        output: pub Field,
        secret: Field, blind: Field, path: [Field; 4], index: u8,
        holder: Field, expires: u64, credential_path: [Field; 4], credential_index: u8,
        thresholds: [u8; 4], minimum: u128, salt: Field, owner_key: Field, terminal: Field) {
    common::funding(policy, bucket, secret, blind, path, index, tree, marker);
    assert((role < 4) & ((role == 3) == (bucket == 1)));
    assert((expires >= cutoff) & (holder != 0));
    let issuance = common::h(10, policy, holder);
    let credential = common::h(11, issuance, common::h(12, role as Field, expires as Field));
    assert(common::root(credential, credential_path, credential_index) == issuer_root);
    assert(unique == common::h(13, policy, holder));
    assert(revision <= 8);
    assert(condition == common::terms(policy, slot, thresholds, minimum, salt));
    assert(owner_commit == common::owner(policy, owner_key));
    assert(output == common::entitlement(owner_commit, terminal));
    assert((secret != owner_key) & (owner_key != terminal) & (secret != terminal));
}
