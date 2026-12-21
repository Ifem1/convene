// BN254 Poseidon2, fixed arity 3 and length IV. Match SDK and EVM.
pub fn h(a: Field, b: Field, c: Field) -> Field {
    std::hash::poseidon2_permutation([a, b, c, 55340232221128654848])[0]
}

pub fn root(leaf: Field, path: [Field; 4], index: u8) -> Field {
    assert(index < 16);
    let mut node = leaf;
    for i in 0..4 {
        let right = ((index >> (i as u8)) & 1) == 1;
        node = if right { h(1, path[i], node) } else { h(1, node, path[i]) };
    }
    node
}

pub fn funding(domain: Field, bucket: u8, secret: Field, blind: Field,
               path: [Field; 4], index: u8, tree: Field, marker: Field) {
    assert(bucket <= 1);
    assert((secret != 0) & (blind != 0));
    let scoped = h(2, domain, bucket as Field);
    let key = h(3, secret, blind);
    assert(root(h(4, scoped, key), path, index) == tree);
    assert(h(5, scoped, key) == marker);
}

pub fn terms(domain: Field, slot: u8, thresholds: [u8; 4], minimum: u128, salt: Field) -> Field {
    assert(slot < 8);
    assert(salt != 0);
    let mut packed: Field = 0;
    for i in 0..4 {
        assert(thresholds[i] <= 8);
        packed = packed * 16 + thresholds[i] as Field;
    }
    h(6, h(domain, slot as Field, salt), h(7, packed, minimum as Field))
}

pub fn owner(domain: Field, secret: Field) -> Field {
    assert(secret != 0);
    h(8, domain, secret)
}

pub fn entitlement(owner_commit: Field, secret: Field) -> Field {
    assert(secret != 0);
    h(9, owner_commit, secret)
}
