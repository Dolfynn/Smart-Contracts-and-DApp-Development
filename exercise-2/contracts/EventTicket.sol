// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title EventTicket
 * @notice Decentralized event ticket booking and resale platform.
 *
 * On-chain:  event definitions (name, price, max tickets), ticket ownership,
 *            transfer/resale logic, payments, access control.
 * Off-chain: event descriptions/images, venue details, UI rendering.
 *
 * Design rationale:
 *   - Ticket ownership MUST be on-chain — it's the core trust guarantee that
 *     prevents double-selling, counterfeit tickets, and unauthorized transfers.
 *   - Event metadata (name, price, supply) is on-chain so buyers can verify
 *     terms trustlessly before purchasing.
 *   - Resale uses a listing model: the owner lists at a price, any buyer can
 *     fill it. The seller receives the resale price directly.
 *   - Rich descriptions, images, and seating charts stay off-chain to save gas.
 */
contract EventTicket {
    // -----------------------------------------------------------------------
    // State
    // -----------------------------------------------------------------------

    address public admin;

    struct Event {
        string name;
        uint256 price;          // ticket price in wei
        uint256 maxTickets;
        uint256 ticketsSold;
        bool active;
    }

    uint256 public eventCount;
    mapping(uint256 => Event) public events;

    // Global ticket counter — each ticket has a unique ID across all events
    uint256 public ticketCount;

    struct Ticket {
        uint256 eventId;
        address owner;
        bool forSale;
        uint256 resalePrice;
    }

    mapping(uint256 => Ticket) public tickets;

    // owner => array of ticket IDs
    mapping(address => uint256[]) private _ownedTickets;

    // -----------------------------------------------------------------------
    // Events (Solidity events, not "events" in the ticketing sense)
    // -----------------------------------------------------------------------

    event EventCreated(
        uint256 indexed eventId,
        string name,
        uint256 price,
        uint256 maxTickets
    );

    event TicketPurchased(
        uint256 indexed ticketId,
        uint256 indexed eventId,
        address indexed buyer
    );

    event TicketTransferred(
        uint256 indexed ticketId,
        address indexed from,
        address indexed to
    );

    event TicketListedForResale(
        uint256 indexed ticketId,
        uint256 price
    );

    event TicketResaleCancelled(uint256 indexed ticketId);

    event TicketResold(
        uint256 indexed ticketId,
        address indexed seller,
        address indexed buyer,
        uint256 price
    );

    event EventDeactivated(uint256 indexed eventId);

    // -----------------------------------------------------------------------
    // Modifiers
    // -----------------------------------------------------------------------

    modifier onlyAdmin() {
        require(msg.sender == admin, "Only admin can perform this action");
        _;
    }

    modifier ticketExists(uint256 ticketId) {
        require(ticketId > 0 && ticketId <= ticketCount, "Ticket does not exist");
        _;
    }

    // -----------------------------------------------------------------------
    // Constructor — seeds two events
    // -----------------------------------------------------------------------

    constructor() {
        admin = msg.sender;
        _createEvent("Blockchain Conference 2025", 0.01 ether, 100);
        _createEvent("Web3 Hackathon", 0.005 ether, 50);
    }

    // -----------------------------------------------------------------------
    // Admin functions
    // -----------------------------------------------------------------------

    /// @notice Admin: create a new ticketed event.
    function createEvent(
        string calldata name,
        uint256 price,
        uint256 maxTickets
    ) external onlyAdmin {
        require(bytes(name).length > 0, "Name cannot be empty");
        require(price > 0, "Price must be greater than 0");
        require(maxTickets > 0, "Must have at least 1 ticket");
        _createEvent(name, price, maxTickets);
    }

    /// @notice Admin: deactivate an event so no more tickets can be sold.
    function deactivateEvent(uint256 eventId) external onlyAdmin {
        require(eventId > 0 && eventId <= eventCount, "Event does not exist");
        require(events[eventId].active, "Event already inactive");
        events[eventId].active = false;
        emit EventDeactivated(eventId);
    }

    /// @notice Admin: withdraw all collected funds.
    function withdrawFunds() external onlyAdmin {
        uint256 balance = address(this).balance;
        require(balance > 0, "No funds to withdraw");
        (bool sent, ) = payable(admin).call{value: balance}("");
        require(sent, "Withdrawal failed");
    }

    // -----------------------------------------------------------------------
    // Ticket purchase
    // -----------------------------------------------------------------------

    /// @notice Buy a ticket for a specific event.
    function buyTicket(uint256 eventId) external payable {
        require(eventId > 0 && eventId <= eventCount, "Event does not exist");
        Event storage evt = events[eventId];
        require(evt.active, "Event is not active");
        require(evt.ticketsSold < evt.maxTickets, "Event is sold out");
        require(msg.value >= evt.price, "Insufficient payment");

        evt.ticketsSold++;
        ticketCount++;

        tickets[ticketCount] = Ticket({
            eventId: eventId,
            owner: msg.sender,
            forSale: false,
            resalePrice: 0
        });
        _ownedTickets[msg.sender].push(ticketCount);

        // Refund overpayment
        uint256 excess = msg.value - evt.price;
        if (excess > 0) {
            (bool refunded, ) = payable(msg.sender).call{value: excess}("");
            require(refunded, "Refund failed");
        }

        emit TicketPurchased(ticketCount, eventId, msg.sender);
    }

    // -----------------------------------------------------------------------
    // Ticket transfer (free transfer between users)
    // -----------------------------------------------------------------------

    /// @notice Transfer your ticket to another address for free.
    function transferTicket(uint256 ticketId, address to)
        external
        ticketExists(ticketId)
    {
        require(tickets[ticketId].owner == msg.sender, "You do not own this ticket");
        require(to != address(0), "Cannot transfer to zero address");
        require(to != msg.sender, "Cannot transfer to yourself");
        require(!tickets[ticketId].forSale, "Cancel resale listing first");

        _transferOwnership(ticketId, msg.sender, to);

        emit TicketTransferred(ticketId, msg.sender, to);
    }

    // -----------------------------------------------------------------------
    // Resale marketplace
    // -----------------------------------------------------------------------

    /// @notice List your ticket for resale at a given price.
    function listForResale(uint256 ticketId, uint256 price)
        external
        ticketExists(ticketId)
    {
        require(tickets[ticketId].owner == msg.sender, "You do not own this ticket");
        require(price > 0, "Resale price must be greater than 0");
        require(!tickets[ticketId].forSale, "Ticket already listed");

        tickets[ticketId].forSale = true;
        tickets[ticketId].resalePrice = price;

        emit TicketListedForResale(ticketId, price);
    }

    /// @notice Cancel a resale listing.
    function cancelResale(uint256 ticketId) external ticketExists(ticketId) {
        require(tickets[ticketId].owner == msg.sender, "You do not own this ticket");
        require(tickets[ticketId].forSale, "Ticket is not listed for resale");

        tickets[ticketId].forSale = false;
        tickets[ticketId].resalePrice = 0;

        emit TicketResaleCancelled(ticketId);
    }

    /// @notice Buy a ticket that is listed for resale. Payment goes to the seller.
    function buyResaleTicket(uint256 ticketId)
        external
        payable
        ticketExists(ticketId)
    {
        Ticket storage t = tickets[ticketId];
        require(t.forSale, "Ticket is not for sale");
        require(msg.sender != t.owner, "You already own this ticket");
        require(msg.value >= t.resalePrice, "Insufficient payment");

        address seller = t.owner;
        uint256 salePrice = t.resalePrice;

        // Clear resale state before transfer
        t.forSale = false;
        t.resalePrice = 0;

        _transferOwnership(ticketId, seller, msg.sender);

        // Pay the seller
        (bool paid, ) = payable(seller).call{value: salePrice}("");
        require(paid, "Payment to seller failed");

        // Refund overpayment
        uint256 excess = msg.value - salePrice;
        if (excess > 0) {
            (bool refunded, ) = payable(msg.sender).call{value: excess}("");
            require(refunded, "Refund failed");
        }

        emit TicketResold(ticketId, seller, msg.sender, salePrice);
    }

    // -----------------------------------------------------------------------
    // View functions
    // -----------------------------------------------------------------------

    /// @notice Get event details.
    function getEvent(uint256 eventId)
        external
        view
        returns (
            string memory name,
            uint256 price,
            uint256 maxTickets,
            uint256 ticketsSold,
            bool active
        )
    {
        require(eventId > 0 && eventId <= eventCount, "Event does not exist");
        Event storage e = events[eventId];
        return (e.name, e.price, e.maxTickets, e.ticketsSold, e.active);
    }

    /// @notice Get all ticket IDs owned by an address.
    function getTicketsByOwner(address owner_)
        external
        view
        returns (uint256[] memory)
    {
        return _ownedTickets[owner_];
    }

    // -----------------------------------------------------------------------
    // Internal helpers
    // -----------------------------------------------------------------------

    function _createEvent(
        string memory name,
        uint256 price,
        uint256 maxTickets
    ) internal {
        eventCount++;
        events[eventCount] = Event({
            name: name,
            price: price,
            maxTickets: maxTickets,
            ticketsSold: 0,
            active: true
        });
        emit EventCreated(eventCount, name, price, maxTickets);
    }

    /// @notice Move ticket ownership and update the tracking arrays.
    function _transferOwnership(
        uint256 ticketId,
        address from,
        address to
    ) internal {
        tickets[ticketId].owner = to;

        // Remove from sender's array
        uint256[] storage fromTickets = _ownedTickets[from];
        for (uint256 i = 0; i < fromTickets.length; i++) {
            if (fromTickets[i] == ticketId) {
                fromTickets[i] = fromTickets[fromTickets.length - 1];
                fromTickets.pop();
                break;
            }
        }

        // Add to receiver's array
        _ownedTickets[to].push(ticketId);
    }
}
