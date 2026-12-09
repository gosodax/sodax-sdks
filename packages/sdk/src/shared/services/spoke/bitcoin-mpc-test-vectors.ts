// Copied from the MPC relay (icon-project/MPC-relay @ 9c39e9c): `contracts/near-bridge/vectors/bip322-vectors.json`
// (BIP-322 official vectors plus scheme-9 withdraw cases) and `common/tests/fixtures/bitcoin-scheme8.json`.
export const bitcoinMpcVectors = {
  bip322Valid: [
    {
      message: '',
      address: 'bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l',
      sender: '2b05d564e6a7a33c087f16e0f730d1440123799d',
      witness:
        '024730440220336801010aaf657d79662cac98a990a43ac6f376af2c84f8f76401ccb9d0231602201693a4e683db4a91944ca5cb11527840366daf583a2c695fccf8e93483b52e34012102c7f12003196442943d8588e01aee840423cc54fc1521526a3b85c2b0cbd58872',
    },
    {
      message: '',
      address: 'bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l',
      sender: '2b05d564e6a7a33c087f16e0f730d1440123799d',
      witness:
        '02483045022100f909d50e28612d21b6fcae4851cbc51429140639e9bef452f13b0f16b37a7d1902202d65f173d52e93e88db731623694afe970d4d69dcbb22fc50bfa831dc9d560cc012102c7f12003196442943d8588e01aee840423cc54fc1521526a3b85c2b0cbd58872',
    },
    {
      message: 'Hello World',
      address: 'bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l',
      sender: '2b05d564e6a7a33c087f16e0f730d1440123799d',
      witness:
        '0247304402206517c8637a7bfc3a154edcba6196d64bbd5b73955cb7da7d1626bcdde466c364022022bf10d19fc0bb69b4596e306b362acaa835293cf693bb176f7324b531f5afec012102c7f12003196442943d8588e01aee840423cc54fc1521526a3b85c2b0cbd58872',
    },
    {
      message: 'Hello World',
      address: 'bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l',
      sender: '2b05d564e6a7a33c087f16e0f730d1440123799d',
      witness:
        '02483045022100ecf2ca796ab7dde538a26bfb09a6c487a7b3fff33f397db6a20eb9af77c0ee8c022062e67e44c8070f49c3a37f5940a8850842daf7cca35e6af61a6c7c91f1e1a1a3012102c7f12003196442943d8588e01aee840423cc54fc1521526a3b85c2b0cbd58872',
    },
    {
      message: 'No prefix fallback',
      address: 'bc1pss0zhytly75awhm6x2hhvd5lnzv3vssgrf9axfheq8ldyzn88ges79fler',
      sender: '841e2b917f27a9d75f7a32af76369f98991642081a4bd326f901fed20a673a33',
      witness:
        '01408960ec0e8f1600bdab5300661a565357055c85b9ce0cc0d4243ae2b6b65f3185f28338d7743637d8c8d498711a9e0a9f21b009c210f1c054490ef61eaf6d0fd1',
    },
    {
      message: '2V6TUTMSH4VQ3Z7WZWKYD7DFNH',
      address: 'bc1qqthe0hz8klx90e7stf6shclhsvqd5ly96pn53v',
      sender: '02ef97dc47b7cc57e7d05a750be3f78300da7c85',
      witness:
        '02483045022100b0ba85d7f1372d67e3977b5174ac91105d7d95b4025db9f44d640cca62a5d6240220093df66a6fe5aead9b9fd5aa54e71784e8882e8bd76fb79b628502c3bf1958d4012102a6e7aeeca8ebbee4b508e2a3b5ce7213b7c39d4387d01b4559e085ae63b4d7d3',
    },
    {
      message: 'PURVOQ544B6HUATVBJZN5EZJUU',
      address: 'bc1pcquvhrqv0q68t4m0hfq6tpn006qrskyc7yrqnp2uyrf2emg3wynsdjyk38',
      sender: 'c038cb8c0c783475d76fba41a5866f7e80385898f10609855c20d2aced117127',
      witness:
        '01407a07645bba9cee6bc2d3408174eb9d7ac3397e7302b2d5b7bc460a225b4ae2c9774ac1ee864f3ff91e76f7ee6ebba49c0828287e0f98c3b9e1ba2a9bd8a66bbc',
    },
  ],
  bip322Invalid: [
    {
      description: 'empty signature',
      message: '',
      sender: '2b05d564e6a7a33c087f16e0f730d1440123799d',
      witness: '',
    },
    {
      description: 'wrong message for valid simple p2wpkh signature (empty message was signed)',
      message: 'Wrong message that was not signed',
      sender: '2b05d564e6a7a33c087f16e0f730d1440123799d',
      witness:
        '024730440220336801010aaf657d79662cac98a990a43ac6f376af2c84f8f76401ccb9d0231602201693a4e683db4a91944ca5cb11527840366daf583a2c695fccf8e93483b52e34012102c7f12003196442943d8588e01aee840423cc54fc1521526a3b85c2b0cbd58872',
    },
    {
      description: 'wrong address for valid simple p2wpkh signature (signed for different address)',
      message: '',
      sender: '0bfb7626e78bce7754b6abe9010108aa6210ac7e0a90fd2da64cb0dabc55fdea',
      witness:
        '024730440220336801010aaf657d79662cac98a990a43ac6f376af2c84f8f76401ccb9d0231602201693a4e683db4a91944ca5cb11527840366daf583a2c695fccf8e93483b52e34012102c7f12003196442943d8588e01aee840423cc54fc1521526a3b85c2b0cbd58872',
    },
    {
      description: 'empty witness stack (single zero byte)',
      message: '',
      sender: '2b05d564e6a7a33c087f16e0f730d1440123799d',
      witness: '00',
    },
    {
      description: 'wrong message for valid simple p2wsh 3-of-3 multisig signature',
      message: 'This is not the message that was signed',
      sender: '0bfb7626e78bce7754b6abe9010108aa6210ac7e0a90fd2da64cb0dabc55fdea',
      witness:
        '0500473044022055fd69aa8f256ab615fda4a5e9f96c50d389df9e86050ea475742df8e7717cb802203718d89c17b68a3f37696bd3c2a6669842cde91ddfaa6efbe15ddc4e08a0803001483045022100ff10b5e0e82358c944228c283de89b60be08d96fd76c9750ada1fe1001ec9371022054cff50006e5165fc30ade80d60260f93fe2daa5394900f4f7e721149ce8951c0148304502210096a45f485c96355421bda0a799e579b729de88258c4dc15bbae8e80ffa456b7c022069d98df41bf0da25498abd6ac57e65e05290218725caa7695e09612e4c60f10601695321027568b11f122ff8a7bc1c57e5c7642055bc618967b2f7bfe8e11fe99903c94dd321020a8bdf79cfa421d9655e9282800f115ff1d9db1e721ceb4248a3fcfec7faa67c21030c529e0ea40a00975d202624e39915daf7bdd2b71f31aa08596838781ce5f33a53ae',
    },
    {
      description: 'wrong message for p2wpkh simple signature',
      message: 'EFGJ4AZYXDV7NDUDSUDB3NCDUC',
      sender: '02ef97dc47b7cc57e7d05a750be3f78300da7c85',
      witness:
        '02483045022100b0ba85d7f1372d67e3977b5174ac91105d7d95b4025db9f44d640cca62a5d6240220093df66a6fe5aead9b9fd5aa54e71784e8882e8bd76fb79b628502c3bf1958d4012102a6e7aeeca8ebbee4b508e2a3b5ce7213b7c39d4387d01b4559e085ae63b4d7d3',
    },
    {
      description: 'wrong signer for p2wpkh simple signature',
      message: '2V6TUTMSH4VQ3Z7WZWKYD7DFNH',
      sender: '4235f08df4e895fa58557a9ad15322f25bc552c8',
      witness:
        '02483045022100b0ba85d7f1372d67e3977b5174ac91105d7d95b4025db9f44d640cca62a5d6240220093df66a6fe5aead9b9fd5aa54e71784e8882e8bd76fb79b628502c3bf1958d4012102a6e7aeeca8ebbee4b508e2a3b5ce7213b7c39d4387d01b4559e085ae63b4d7d3',
    },
    {
      description: 'wrong message for p2tr simple signature',
      message: '56VM6YK6Y76XTBXNPITF232EPX',
      sender: 'c038cb8c0c783475d76fba41a5866f7e80385898f10609855c20d2aced117127',
      witness:
        '01407a07645bba9cee6bc2d3408174eb9d7ac3397e7302b2d5b7bc460a225b4ae2c9774ac1ee864f3ff91e76f7ee6ebba49c0828287e0f98c3b9e1ba2a9bd8a66bbc',
    },
    {
      description: 'wrong signer for p2tr simple signature',
      message: 'PURVOQ544B6HUATVBJZN5EZJUU',
      sender: 'fad967bdf36d2ac8dc63c4fdf8252d1f7cab86e1dd5e3b8925bccfd182c8c8f6',
      witness:
        '01407a07645bba9cee6bc2d3408174eb9d7ac3397e7302b2d5b7bc460a225b4ae2c9774ac1ee864f3ff91e76f7ee6ebba49c0828287e0f98c3b9e1ba2a9bd8a66bbc',
    },
    {
      description: 'wrong message for p2wsh-multisig-2of2 simple signature',
      message: 'DL2KXDPQAN63YIQPIP34O3XYVX',
      sender: '7690f1a061e1992ae5b672d820ed71c536f3eee13cf968ec76ae47c4b3f81069',
      witness:
        '04004830450221008a9757fd0a3dba9347c5584e3cf8ee226e160960fcad6c365625169a1bd0726f022009b93edc15625a4a6ebb6448fb8d5dc2d950fe6ff4d46f3ad294c50b30c57e8901483045022100d0eefb0c9b1a33b20ef87b74eaca77ba6cd707ae0234d3b07f68ac66e3df766c0220696080ec114a45ecaa53e113580c75de617fbc9c2f7dceadfaebe2ffd79cc19201475221036cbbf3b066eac7bc9328889a120269821cba2a21ce566e587eade93eeeb84048210281856452ca5e031c117cceafe0644184dfe01b14dfa4fa99b8e9412186714c9652ae',
    },
    {
      description: 'wrong signer for p2wsh-multisig-2of2 simple signature',
      message: 'G7ZTXXOVJFHGDD6XYJAGBAMT5A',
      sender: 'af99370f49874705ef6e395c3b33e72d2af84e88f14dea6e07efc8518e1301f2',
      witness:
        '04004830450221008a9757fd0a3dba9347c5584e3cf8ee226e160960fcad6c365625169a1bd0726f022009b93edc15625a4a6ebb6448fb8d5dc2d950fe6ff4d46f3ad294c50b30c57e8901483045022100d0eefb0c9b1a33b20ef87b74eaca77ba6cd707ae0234d3b07f68ac66e3df766c0220696080ec114a45ecaa53e113580c75de617fbc9c2f7dceadfaebe2ffd79cc19201475221036cbbf3b066eac7bc9328889a120269821cba2a21ce566e587eade93eeeb84048210281856452ca5e031c117cceafe0644184dfe01b14dfa4fa99b8e9412186714c9652ae',
    },
    {
      description: 'wrong message for p2wsh-multisig-3of3 simple signature',
      message: 'UKLIJM5HKKQEIFJ44R7UIQFMYL',
      sender: 'e8afbbbbe581912dba6d2eaf72ab5089a9f7e13aa909abb093d0370ac4e6a51e',
      witness:
        '050047304402202348e87e9bf9509957d6761fa116e613eb1356ee0ba489bb2da58d236642519f0220126e6e54ac0f0a1fa4f017a7afc7b08e57e8b6eee6e2ab6bfd4f22d83ce3bade014830450221008c3859c96e0d2ccbcf06eb05178efe6cb635607ef02890ea205ac8ac7640279402201137c1c3b909848485bbdbc8a2615c105ff536c37a7348772a335ca6634066d301483045022100fe5514fb005e037a6bb7cbc746971037beb739867c2fad437cdd1023f8241e9302201daa1f08285cd4c7d2c76a780303d9a87b7524e27b66df95ac7743723f1a26d00169532102a8d34dd98e3f4983f913eec380edc4dd20a9b3b2b218040b8f77d863f0566e1c2102e8175a94cb706e3731daf26355e96fec1266974ad8ed0e737be3d67a7ead6f9b21032b697ab95806cebdb5b9fceadde920da97cb4373b6d2992a2e98f17f944905da53ae',
    },
    {
      description: 'wrong signer for p2wsh-multisig-3of3 simple signature',
      message: 'Z3SB7SRL555ZGOHVMYT5WG7RIZ',
      sender: '9e2d8503477d5b90cd4aabffad04b1cbf70c07cc6966d0ad3c14f263eb370e19',
      witness:
        '050047304402202348e87e9bf9509957d6761fa116e613eb1356ee0ba489bb2da58d236642519f0220126e6e54ac0f0a1fa4f017a7afc7b08e57e8b6eee6e2ab6bfd4f22d83ce3bade014830450221008c3859c96e0d2ccbcf06eb05178efe6cb635607ef02890ea205ac8ac7640279402201137c1c3b909848485bbdbc8a2615c105ff536c37a7348772a335ca6634066d301483045022100fe5514fb005e037a6bb7cbc746971037beb739867c2fad437cdd1023f8241e9302201daa1f08285cd4c7d2c76a780303d9a87b7524e27b66df95ac7743723f1a26d00169532102a8d34dd98e3f4983f913eec380edc4dd20a9b3b2b218040b8f77d863f0566e1c2102e8175a94cb706e3731daf26355e96fec1266974ad8ed0e737be3d67a7ead6f9b21032b697ab95806cebdb5b9fceadde920da97cb4373b6d2992a2e98f17f944905da53ae',
    },
  ],
  scheme9: [
    {
      label: 'p2wpkh',
      address: 'bc1ql3e9pgs3mmwuwrh95fecme0s0qtn2880lsvsd5',
      sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
      message: {
        to: '2222222222222222222222222222222222222222',
        data: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff',
        nonce: 7,
        chain_id: 322,
      },
      messageHash: '9ab2ec719acc705ae1bd8a275b00de5f579ad99c4979540be15329d8efb8f8ec',
      text: '0x9ab2ec719acc705ae1bd8a275b00de5f579ad99c4979540be15329d8efb8f8ec',
      witness:
        '02483045022100dd42c4792ba88d9615c4e5f10f0cd631b722a28e0c72202f29fe17f5043b729c02200b2d66ca2f9d7d53ce3805be51a8108c1675bfd584fabc04a1b9f8fc495065e00121034f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa',
    },
    {
      label: 'p2tr_default',
      address: 'bc1p9fjtrm3nwhemkjek0wxtswz2glmneu33w9lcylrvd7alttk0psmq6cnwza',
      sender: '2a64b1ee3375f3bb4b367b8cb8384a47f73cf231717f827c6c6fbbf5aecf0c36',
      message: {
        to: '2222222222222222222222222222222222222222',
        data: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff',
        nonce: 7,
        chain_id: 322,
      },
      messageHash: '71336c335879d09a1e968a97c1135fb7f3562c8985bd55b18cae127f83a4a8b9',
      text: '0x71336c335879d09a1e968a97c1135fb7f3562c8985bd55b18cae127f83a4a8b9',
      witness:
        '0140b648759694ac518e63ade07b5c9bfdfaf258c7c0e6586bfbfee2a218d99748a88c237cb6301a0218e43bea1239c1465d35410fe47c482d2c49aa2a3b60f22be0',
    },
    {
      label: 'p2tr_sighash_all',
      address: 'bc1p9fjtrm3nwhemkjek0wxtswz2glmneu33w9lcylrvd7alttk0psmq6cnwza',
      sender: '2a64b1ee3375f3bb4b367b8cb8384a47f73cf231717f827c6c6fbbf5aecf0c36',
      message: {
        to: '2222222222222222222222222222222222222222',
        data: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedfe0e1e2e3e4e5e6e7e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff',
        nonce: 8,
        chain_id: 322,
      },
      messageHash: 'fde4d01fb215e82b1a9ca3b9f1e3ef8835ecdb5fc17df1fd05ce4dc981a64b17',
      text: '0xfde4d01fb215e82b1a9ca3b9f1e3ef8835ecdb5fc17df1fd05ce4dc981a64b17',
      witness:
        '0141579cacc108dfe7bf3dfe120f298a36b721930ab48009448459b43464018c22c78dab1cf5102c80a877ed6a6c28cba4e8957497b6951bff43c01f796d2882300401',
    },
  ],
  scheme8: {
    message: {
      to: '2222222222222222222222222222222222222222',
      data: '',
      nonce: 7,
      chain_id: 322,
    },
    messageHash: '7d2997039378f2a412b11728656ffcd4bdba65e17f987c21295f57e5704ba3c9',
    privateKey: '1111111111111111111111111111111111111111111111111111111111111111',
    sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
    signatures: [
      {
        header: 31,
        signature_hex:
          '1f554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        header: 32,
        signature_hex:
          '20554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23ec57bfa388b8a9ffa687b722f130f7e0e05f4c0506c3798b7dd92cfbcfc3c80c7',
      },
      {
        header: 39,
        signature_hex:
          '27554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        header: 40,
        signature_hex:
          '28554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23ec57bfa388b8a9ffa687b722f130f7e0e05f4c0506c3798b7dd92cfbcfc3c80c7',
      },
    ],
    rejects: [
      {
        case: 'foreign_key',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1fd626c87c09bab53195e5f44867171e2bb089b51d28117e87acd6126292640fee05fd9fd2e4c74fe4465686f29184b13da43751050aeb5f249e338809c5cf2407',
      },
      {
        case: 'wrong_sender',
        sender: '531260aa2a199e228c537dfa42c82bea2c7c1f4d',
        signature_hex:
          '1f554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'zcash_magic',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1fc44ba127707756dcef14ee4f76207361574007c6bbe2319f8edc05943d7479ed31d3a918c1f44dc12f1693c0b3b8f957eb8f5c9532c688edcbe363b43974a63d',
      },
      {
        case: 'unframed_digest',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1f3ca308ad7c2c4ef9b6e48bc7377863215c2dc7fe5b5274e3191aa08426b38c7a2017a29babda36774eacfabccd8ab4ab765254bbd353ee87f3d0dcb0bc6dbbb4',
      },
      {
        case: 'uncompressed_owner',
        sender: 'e4e517ee07984a4000cd7b00cbcb545911c541c4',
        signature_hex:
          '2012994f6857bbff1ab3db85ae8be0e93375aac14e86dac0e98dc47cdc400f36f819e919bf28f9977114ab6fa1c272ab2ddda8316d4a66e3d9681fbe62b30d3b5d',
      },
      {
        case: 'x_only_sender',
        sender: '4f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa',
        signature_hex:
          '1f60bc59ba7d3d777159201c78dd063c9fba83a31e9257f176dbbbbb2959be1faf0f60ee339e7c640f6914d43c99532a18c95b718ce75011f92eef2436a9d94dbc',
      },
      {
        case: 'header_0',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '00554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_26',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1a554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_27',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1b554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_28',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1c554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_29',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1d554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_30',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1e554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_35',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '23554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_36',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '24554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_37',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '25554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_38',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '26554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_43',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '2b554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_255',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          'ff554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_33_no_recovery',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '21554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_34_no_recovery',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '22554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_41_no_recovery',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '29554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'header_42_no_recovery',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '2a554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'length_0',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex: '',
      },
      {
        case: 'length_64',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 'length_66',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1f554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e3a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a00',
      },
      {
        case: 'r_zero',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1f00000000000000000000000000000000000000000000000000000000000000003a8405c77475600597848dd0ecf081f0b4ba1c9643110783e23f8ecfd3f9c07a',
      },
      {
        case: 's_zero',
        sender: 'fc7250a211deddc70ee5a2738de5f07817351cef',
        signature_hex:
          '1f554e69161cd1f4d2aabf983c30b6a89e8685c639fbcf1e0420cd971ab086a23e0000000000000000000000000000000000000000000000000000000000000000',
      },
    ],
  },
} as const;
