pragma circom 2.1.6;

template PathCommitProof() {
    signal input pathHashField;
    signal input challengeField;

    signal input routeNonce;
    signal input routeDigest;

    signal combined;
    signal witnessBinding;

    combined <== pathHashField + challengeField;
    witnessBinding <== routeDigest + routeNonce;

    witnessBinding === combined;
}

component main {public [pathHashField, challengeField]} = PathCommitProof();
