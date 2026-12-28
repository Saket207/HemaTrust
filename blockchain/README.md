# Blockchain

The audit log contract. It stores fingerprints of decisions, so a later change can be found. It never stores patient data.
Built with Solidity 0.8.24, OpenZeppelin and Hardhat.

## Layout

| Path | What is inside |
|---|---|
| `contracts/HemaTrustAudit.sol` | The contract |
| `scripts/deploy.js` | Puts the contract on a chain. Also writes the address to `deployments/` and to the backend |
| `test/` | Contract tests |
| `deployments/` | Address of the last deployment for each network |
| `hardhat.config.js` | Networks and compiler settings |
| `metamask_config.json` | Network details to type into MetaMask. No program reads this file |

## Commands

Run inside `blockchain/`.

```bash
npm install
npm run node           # start the local chain and leave it open
npm run deploy:local   # in a second terminal, after every start of the chain
npm test
```

`npm run deploy:amoy` uses a public test network and needs a funded **test** wallet key.

More: [blockchain audit](../docs/06-blockchain-audit.md).
