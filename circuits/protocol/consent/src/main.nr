// A proof of current ownership authorizes exactly one successor statement.
// No public wallet signature links this slot to a funding address.
fn main(policy: pub Field, slot: pub u8, revision: pub u8, condition: pub Field,
        role: pub u8, bucket: pub u8, current_owner: pub Field, current_output: pub Field,
        new_owner: pub Field, new_output: pub Field, marker: pub Field,
        refund: pub Field, expiry: pub u64,
        owner_key: Field, terminal: Field, refund_key: Field) {
    assert((slot < 8) & (revision < 8) & (role < 4) & (bucket <= 1));
    assert((condition != 0) & (marker != 0) & (expiry != 0));
    assert(current_owner == common::owner(policy, owner_key));
    assert(current_output == common::entitlement(current_owner, terminal));
    assert(refund == common::entitlement(current_owner, refund_key));
    assert((new_owner != current_owner) & (new_output != current_output) & (refund_key != terminal));
}
