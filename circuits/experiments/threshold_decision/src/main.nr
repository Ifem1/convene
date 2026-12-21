// EXPERIMENT ONLY. Not tied to a commitment, funded inventory, chain, round,
// role, mask, pass, owner, or verifier key. Never use to authorize funds.
// Restricted to three synthetic roles and 64-bit quote values for feasibility
// testing. This is not the PRD's final public-input schema.
fn main(counts: pub [u8; 3], total_quote: pub u64, result: pub bool, thresholds: [u8; 3], min_quote: u64) {
    for i in 0..3 {
        assert(counts[i] <= 8);
        assert(thresholds[i] <= 8);
    }
    let meets = (counts[0] >= thresholds[0]) & (counts[1] >= thresholds[1]) & (counts[2] >= thresholds[2]) & (total_quote >= min_quote);
    assert(result == meets);
}

#[test]
fn true_decision() {
    main([2, 1, 0], 20, true, [2, 1, 0], 20);
}

#[test]
fn false_decision() {
    main([1, 1, 0], 20, false, [2, 1, 0], 20);
}

#[test(should_fail)]
fn reject_wrong_true() {
    main([1, 1, 0], 20, true, [2, 1, 0], 20);
}

#[test(should_fail)]
fn reject_wrong_false() {
    main([2, 1, 0], 20, false, [2, 1, 0], 20);
}

#[test(should_fail)]
fn reject_threshold_out_of_range() {
    main([2, 1, 0], 20, false, [9, 1, 0], 20);
}

#[test(should_fail)]
fn reject_count_out_of_range() {
    main([9, 1, 0], 20, true, [2, 1, 0], 20);
}
