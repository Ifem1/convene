fn main(chain: pub Field, launcher: pub Field, version: pub Field, policy: pub Field,
        frozen: pub Field, pass: pub u8, mask_hash: pub Field, counts: pub [u8; 4],
        total_quote: pub u128, slot: pub u8, revision: pub u8, condition: pub Field,
        result: pub bool, thresholds: [u8; 4], minimum: u128, salt: Field) {
    assert(chain == 97);
    assert(version == 1);
    assert((launcher != 0) & (frozen != 0) & (mask_hash != 0));
    assert((pass < 8) & (revision <= 8));
    assert(condition == common::terms(policy, slot, thresholds, minimum, salt));
    let mut meets = total_quote >= minimum;
    let mut size: u8 = 0;
    for i in 0..4 {
        assert(counts[i] <= 8);
        size = size + counts[i];
        meets = meets & (counts[i] >= thresholds[i]);
    }
    assert((size > 0) & (size <= 8));
    assert(result == meets);
}
