# Exercise 1 — Vending Machine dApp

## How to Run

### Prerequisites
- Node.js 18+
- MetaMask browser extension
- A local Ethereum node (Hardhat node or Ganache)

### Setup & Deploy
```bash
cd implementation/exercise-1
npm install
npx hardhat compile
npx hardhat node                          # terminal 1: start local blockchain
npx hardhat run scripts/deploy.js --network localhost  # terminal 2: deploy
```
Copy the deployed contract address and paste it when the frontend prompts you.

### Run the Frontend
Open `app/index.html` in a browser. Connect MetaMask to the local network (localhost:8545), then connect your wallet in the app.

### Run Tests
```bash
npx hardhat test
```

## Test Cases (17 tests)

| # | Test | Category |
|---|------|----------|
| 1 | Deployer is set as owner | Deployment |
| 2 | Contract initializes with 3 products | Deployment |
| 3 | Buy 1 item with exact payment | Successful purchase |
| 4 | Buy multiple units at once | Successful purchase |
| 5 | Overpayment is refunded | Successful purchase |
| 6 | Revert on insufficient payment | Failed purchase |
| 7 | Revert when stock is insufficient | Out of stock |
| 8 | Non-owner cannot restock | Permission failure |
| 9 | Non-owner cannot add products | Permission failure |
| 10 | Non-owner cannot withdraw funds | Permission failure |
| 11 | Stock, purchaseCount, and ownership update correctly | State changes |
| 12 | Contract balance updates after purchase | State changes |
| 13 | Owner can restock (event emitted) | Admin operations |
| 14 | Owner can add a new product | Admin operations |
| 15 | Owner can withdraw collected funds | Admin operations |
| 16 | Revert on non-existent product | Edge case |
| 17 | Revert on zero quantity | Edge case |

## Design Choices — On-Chain vs Off-Chain

### On-Chain (smart contract)
- **Product catalog** (id, name, price, stock): stored on-chain so users can trustlessly verify what they're buying and at what price. Names are short strings kept on-chain for auditability.
- **Purchase records & ownership**: each purchase gets a unique ID linked to the buyer's address. This is the core trust guarantee — ownership is verifiable on-chain without relying on a central database.
- **Payment handling**: ETH transfers, overpayment refunds, and fund withdrawals all happen on-chain for trustless execution.
- **Access control**: the `onlyOwner` modifier restricts admin actions (restock, add product, withdraw) to the contract deployer.

### Off-Chain (frontend / client)
- **Product descriptions and images**: these are purely cosmetic and would waste gas to store on-chain. The frontend can enrich each product ID with descriptions, icons, etc.
- **Transaction history display**: while purchase records live on-chain, the formatted display (dates, tables) is rendered off-chain.
- **UI state** (selected quantities, form inputs): ephemeral and has no reason to be on-chain.

### Security Considerations
- **Input validation**: all public functions validate inputs (non-zero quantity, sufficient payment, existing products, stock availability).
- **Overpayment refund**: excess ETH is returned to the buyer, preventing accidental loss.
- **Reentrancy**: the refund uses a low-level `call` but state is updated before the external call, following the checks-effects-interactions pattern.
- **Access control**: admin functions are gated with `onlyOwner`. Only the deployer can restock, add products, change prices, or withdraw funds.
- **No replay risk**: each purchase modifies state (decrements stock, increments purchaseCount), making replays impossible.
