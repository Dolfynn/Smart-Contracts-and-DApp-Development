# Exercise 2 — Event Ticket Booking & Resale

## Architecture

Both the web2 and web3 versions share a **single frontend** (`app/index.html`) with a mode toggle. The same HTML/JS code renders the UI in both modes — only the data source changes:

- **Web2 mode**: the frontend calls a Flask REST API (`app/web2/app.py`) backed by SQLite.
- **Web3 mode**: the frontend calls the `EventTicket` smart contract via MetaMask + ethers.js.

This design directly demonstrates the assignment's core question: what changes when you swap a centralized backend for a smart contract? The answer is visible in the code — every action function (buyTicket, transferTicket, listResale, etc.) has a `if (mode === "web2") ... else ...` branch, showing exactly where trust shifts from server to contract.

## How to Run

### Web2 Mode
```bash
pip install flask flask-cors
cd implementation/exercise-2/app/web2
python app.py
```
Open http://localhost:5000. Select a user from the dropdown (admin, alice, or bob) and click Login.

### Web3 Mode
```bash
cd implementation/exercise-2
npm install
npx hardhat compile
npx hardhat node                          # terminal 1
npx hardhat run scripts/deploy.js --network localhost  # terminal 2
```
Open `app/index.html` in a browser (or http://localhost:5000 if Flask is running). Click the **Web3** toggle, connect MetaMask to localhost:8545, and paste the deployed contract address.

### Run Tests
```bash
cd implementation/exercise-2
npx hardhat test
```

## Test Cases (15 tests)

| # | Test | Required Category |
|---|------|-------------------|
| 1 | Admin set and two events seeded | Deployment |
| 2 | Buy a ticket with correct payment | 1. Successful purchase |
| 3 | Revert on insufficient payment | 2. Failed purchase |
| 4 | Revert when event is sold out | 2. Failed purchase |
| 5 | Revert when event is deactivated | 2. Failed purchase |
| 6 | Owner transfers ticket to another user | 3. Successful transfer |
| 7 | Non-owner cannot transfer a ticket | 4. Failed transfer |
| 8 | Full resale flow: list → buy → seller paid | 5. Successful resale |
| 9 | Non-admin cannot create an event | 6. Permission failure |
| 10 | Non-admin cannot deactivate an event | 6. Permission failure |
| 11 | Cannot double-list a ticket for resale | 7. Invalid state transition |
| 12 | Cannot transfer a listed ticket | 7. Invalid state transition |
| 13 | Cannot buy a ticket not listed for sale | 7. Invalid state transition |
| 14 | Ownership correct after buy → transfer → resale chain | 8. Final ownership |
| 15 | Multiple tickets across multiple users tracked correctly | 8. Final ownership |

## Design Choices — On-Chain vs Off-Chain

### On-Chain (smart contract)
- **Event definitions** (name, price, max tickets, sold count, active flag): stored on-chain so buyers can verify event terms trustlessly.
- **Ticket ownership**: the core trust guarantee — each ticket has a unique ID and a verifiable owner. Prevents counterfeiting and double-selling.
- **Transfer and resale logic**: enforced by the contract, so ownership transitions are atomic and tamper-proof. The seller receives ETH directly from the buyer via the contract.
- **Access control**: admin-only functions (createEvent, deactivateEvent) are enforced on-chain via the `onlyAdmin` modifier.

### Off-Chain (frontend / client)
- **Event descriptions, venue details, images**: cosmetic data that would waste gas on-chain.
- **User profiles and display names**: the web3 version identifies users by wallet address; rich profiles stay off-chain.
- **UI state**: page navigation, form inputs, toast messages.

## Web2 vs Web3 Comparison

| Aspect | Web2 (Flask + SQLite) | Web3 (Solidity + MetaMask) |
|--------|----------------------|---------------------------|
| **Trust model** | Users trust the server operator. The admin can silently modify the database (change ownership, alter prices, delete records). | Rules are enforced by the smart contract on-chain. Nobody — including the admin — can violate the contract logic. |
| **Identity** | Username selected from a dropdown. The server tracks who is logged in via sessions. | Wallet address (public key) via MetaMask. Pseudonymous. Identity is cryptographic. |
| **Payments** | Simulated (no real money changes hands). The server tracks ownership in a database column. | Real ETH transfers via blockchain transactions. Payment is atomic with ownership transfer. |
| **Resale** | The server mediates the trade. If the server goes down, the marketplace is gone. | Peer-to-peer via the contract. The seller lists, the buyer pays, and the contract atomically transfers ownership and funds. No intermediary needed. |
| **Data integrity** | The database can be modified, corrupted, or lost. Backups are the operator's responsibility. | On-chain data is immutable and replicated across all nodes. No single point of failure. |
| **Cost** | Free to write data (just a database INSERT). | Every write operation costs gas. Storage is expensive — only essential data goes on-chain. |
| **Speed** | Instant responses. | Transactions require block confirmation (seconds on L2, minutes on L1). |
| **Flexibility** | Easy to add features, change schemas, migrate data. | Contract logic is immutable once deployed. Upgrades require migration strategies (proxy patterns, new deployments). |
| **Transfer recipient** | Selected from a dropdown of known users (server knows all users). | Entered as a raw Ethereum address (no central user registry). |

### Key Takeaway
The web3 version moves the **trust** from the server operator to the smart contract. In the web2 version, users trust that the admin won't tamper with ownership records. In the web3 version, the contract code *is* the authority — it cannot be changed after deployment, and every state transition is publicly verifiable on the blockchain. Both versions share the same frontend, making the architectural difference clearly visible in the code: every user action branches on `mode === "web2"` vs `"web3"`, swapping an HTTP API call for a blockchain transaction.
