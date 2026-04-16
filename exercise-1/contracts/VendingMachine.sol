// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title VendingMachine
 * @notice A decentralized vending machine where users pay ETH to buy items.
 *
 * On-chain: product catalog (id, price, stock), ownership of purchased items,
 *           payment handling, access control.
 * Off-chain: product descriptions/images, UI rendering, transaction history display.
 *
 * Design rationale:
 *   - Only essential data (prices, stock counts, ownership) lives on-chain
 *     because storage is expensive and permanent.
 *   - Product names are stored as short strings on-chain so the contract is
 *     self-describing — useful for events and auditability without an external DB.
 *   - Descriptions and images stay off-chain (frontend) to save gas.
 *   - Each purchase mints a unique purchaseId so ownership is individually trackable.
 */
contract VendingMachine {
    // -----------------------------------------------------------------------
    // State
    // -----------------------------------------------------------------------

    address public owner;

    struct Product {
        string name;
        uint256 price;     // in wei
        uint256 stock;
        bool exists;
    }

    // productId => Product
    mapping(uint256 => Product) public products;
    uint256 public productCount;

    // Global purchase counter — each purchase gets a unique ID
    uint256 public purchaseCount;

    struct Purchase {
        uint256 productId;
        address buyer;
        uint256 timestamp;
    }

    // purchaseId => Purchase record
    mapping(uint256 => Purchase) public purchases;

    // buyer => array of purchaseIds they own
    mapping(address => uint256[]) private _ownedPurchases;

    // -----------------------------------------------------------------------
    // Events
    // -----------------------------------------------------------------------

    event ItemPurchased(
        uint256 indexed purchaseId,
        uint256 indexed productId,
        address indexed buyer,
        uint256 quantity,
        uint256 totalPaid
    );

    event ProductRestocked(
        uint256 indexed productId,
        uint256 addedQuantity,
        uint256 newStock
    );

    event ProductAdded(
        uint256 indexed productId,
        string name,
        uint256 price,
        uint256 initialStock
    );

    event ProductPriceUpdated(
        uint256 indexed productId,
        uint256 oldPrice,
        uint256 newPrice
    );

    event FundsWithdrawn(address indexed to, uint256 amount);

    // -----------------------------------------------------------------------
    // Modifiers
    // -----------------------------------------------------------------------

    modifier onlyOwner() {
        require(msg.sender == owner, "Only the owner can perform this action");
        _;
    }

    // -----------------------------------------------------------------------
    // Constructor — seeds the machine with three products
    // -----------------------------------------------------------------------

    constructor() {
        owner = msg.sender;

        _addProduct("Water Bottle", 0.001 ether, 50);
        _addProduct("Chocolate Bar", 0.002 ether, 30);
        _addProduct("Energy Drink", 0.003 ether, 20);
    }

    // -----------------------------------------------------------------------
    // Public / External functions
    // -----------------------------------------------------------------------

    /// @notice Buy `quantity` units of a product. Sends exact or excess ETH.
    /// @param productId The product to purchase.
    /// @param quantity  How many units to buy (must be >= 1).
    function purchase(uint256 productId, uint256 quantity) external payable {
        require(quantity > 0, "Quantity must be at least 1");
        require(products[productId].exists, "Product does not exist");
        require(products[productId].stock >= quantity, "Not enough stock");

        uint256 totalCost = products[productId].price * quantity;
        require(msg.value >= totalCost, "Insufficient payment");

        // Update stock
        products[productId].stock -= quantity;

        // Record each unit as its own purchase for individual ownership tracking
        for (uint256 i = 0; i < quantity; i++) {
            purchaseCount++;
            purchases[purchaseCount] = Purchase({
                productId: productId,
                buyer: msg.sender,
                timestamp: block.timestamp
            });
            _ownedPurchases[msg.sender].push(purchaseCount);
        }

        // Refund overpayment
        uint256 excess = msg.value - totalCost;
        if (excess > 0) {
            (bool refunded, ) = payable(msg.sender).call{value: excess}("");
            require(refunded, "Refund failed");
        }

        emit ItemPurchased(purchaseCount, productId, msg.sender, quantity, totalCost);
    }

    /// @notice Admin: add a brand-new product to the machine.
    function addProduct(
        string calldata name,
        uint256 price,
        uint256 initialStock
    ) external onlyOwner {
        require(price > 0, "Price must be greater than 0");
        require(bytes(name).length > 0, "Name cannot be empty");
        _addProduct(name, price, initialStock);
    }

    /// @notice Admin: restock an existing product.
    function restock(uint256 productId, uint256 quantity) external onlyOwner {
        require(products[productId].exists, "Product does not exist");
        require(quantity > 0, "Quantity must be at least 1");

        products[productId].stock += quantity;

        emit ProductRestocked(productId, quantity, products[productId].stock);
    }

    /// @notice Admin: update the price of an existing product.
    function updatePrice(uint256 productId, uint256 newPrice) external onlyOwner {
        require(products[productId].exists, "Product does not exist");
        require(newPrice > 0, "Price must be greater than 0");

        uint256 oldPrice = products[productId].price;
        products[productId].price = newPrice;

        emit ProductPriceUpdated(productId, oldPrice, newPrice);
    }

    /// @notice Admin: withdraw all collected funds from the contract.
    function withdrawFunds() external onlyOwner {
        uint256 balance = address(this).balance;
        require(balance > 0, "No funds to withdraw");

        (bool sent, ) = payable(owner).call{value: balance}("");
        require(sent, "Withdrawal failed");

        emit FundsWithdrawn(owner, balance);
    }

    // -----------------------------------------------------------------------
    // View functions
    // -----------------------------------------------------------------------

    /// @notice Get full product info by id.
    function getProduct(uint256 productId)
        external
        view
        returns (string memory name, uint256 price, uint256 stock)
    {
        require(products[productId].exists, "Product does not exist");
        Product storage p = products[productId];
        return (p.name, p.price, p.stock);
    }

    /// @notice Get all purchase IDs owned by an address.
    function getPurchasesByBuyer(address buyer)
        external
        view
        returns (uint256[] memory)
    {
        return _ownedPurchases[buyer];
    }

    // -----------------------------------------------------------------------
    // Internal helpers
    // -----------------------------------------------------------------------

    function _addProduct(
        string memory name,
        uint256 price,
        uint256 initialStock
    ) internal {
        productCount++;
        products[productCount] = Product({
            name: name,
            price: price,
            stock: initialStock,
            exists: true
        });
        emit ProductAdded(productCount, name, price, initialStock);
    }
}
