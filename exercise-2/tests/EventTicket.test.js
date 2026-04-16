const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  loadFixture,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("EventTicket", function () {
  async function deployFixture() {
    const [admin, user1, user2, user3] = await ethers.getSigners();
    const EventTicket = await ethers.getContractFactory("EventTicket");
    const et = await EventTicket.deploy();
    return { et, admin, user1, user2, user3 };
  }

  // -----------------------------------------------------------------------
  // Deployment
  // -----------------------------------------------------------------------
  describe("Deployment", function () {
    it("should set admin and seed two events", async function () {
      const { et, admin } = await loadFixture(deployFixture);
      expect(await et.admin()).to.equal(admin.address);
      expect(await et.eventCount()).to.equal(2);
    });
  });

  // -----------------------------------------------------------------------
  // 1. Successful ticket purchase
  // -----------------------------------------------------------------------
  describe("Ticket purchase", function () {
    it("should allow a user to buy a ticket with correct payment", async function () {
      const { et, user1 } = await loadFixture(deployFixture);

      const price = ethers.parseEther("0.01");
      await expect(et.connect(user1).buyTicket(1, { value: price }))
        .to.emit(et, "TicketPurchased")
        .withArgs(1, 1, user1.address);

      const ticket = await et.tickets(1);
      expect(ticket.owner).to.equal(user1.address);
      expect(ticket.eventId).to.equal(1);

      const owned = await et.getTicketsByOwner(user1.address);
      expect(owned.length).to.equal(1);
    });
  });

  // -----------------------------------------------------------------------
  // 2. Failed purchase when rules are not satisfied
  // -----------------------------------------------------------------------
  describe("Failed purchase", function () {
    it("should revert when payment is insufficient", async function () {
      const { et, user1 } = await loadFixture(deployFixture);

      await expect(
        et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.001") })
      ).to.be.revertedWith("Insufficient payment");
    });

    it("should revert when event is sold out", async function () {
      const { et, admin } = await loadFixture(deployFixture);

      // Create a tiny event with only 1 ticket
      await et.connect(admin).createEvent("Tiny Event", ethers.parseEther("0.001"), 1);
      const eventId = await et.eventCount(); // 3

      const [, user1, user2] = await ethers.getSigners();
      await et.connect(user1).buyTicket(eventId, { value: ethers.parseEther("0.001") });

      await expect(
        et.connect(user2).buyTicket(eventId, { value: ethers.parseEther("0.001") })
      ).to.be.revertedWith("Event is sold out");
    });

    it("should revert when event is deactivated", async function () {
      const { et, admin, user1 } = await loadFixture(deployFixture);

      await et.connect(admin).deactivateEvent(1);

      await expect(
        et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") })
      ).to.be.revertedWith("Event is not active");
    });
  });

  // -----------------------------------------------------------------------
  // 3. Successful transfer of a ticket
  // -----------------------------------------------------------------------
  describe("Ticket transfer", function () {
    it("should allow the owner to transfer a ticket to another user", async function () {
      const { et, user1, user2 } = await loadFixture(deployFixture);

      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });

      await expect(et.connect(user1).transferTicket(1, user2.address))
        .to.emit(et, "TicketTransferred")
        .withArgs(1, user1.address, user2.address);

      const ticket = await et.tickets(1);
      expect(ticket.owner).to.equal(user2.address);

      const u1Tickets = await et.getTicketsByOwner(user1.address);
      const u2Tickets = await et.getTicketsByOwner(user2.address);
      expect(u1Tickets.length).to.equal(0);
      expect(u2Tickets.length).to.equal(1);
    });
  });

  // -----------------------------------------------------------------------
  // 4. Failed transfer by a user who is not the owner
  // -----------------------------------------------------------------------
  describe("Failed transfer — not owner", function () {
    it("should revert when a non-owner tries to transfer a ticket", async function () {
      const { et, user1, user2 } = await loadFixture(deployFixture);

      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });

      await expect(
        et.connect(user2).transferTicket(1, user2.address)
      ).to.be.revertedWith("You do not own this ticket");
    });
  });

  // -----------------------------------------------------------------------
  // 5. Successful resale flow
  // -----------------------------------------------------------------------
  describe("Resale flow", function () {
    it("should allow listing, buying resale, and paying the seller", async function () {
      const { et, user1, user2 } = await loadFixture(deployFixture);

      // User1 buys a ticket
      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });

      // User1 lists it for resale at 0.02 ETH
      const resalePrice = ethers.parseEther("0.02");
      await expect(et.connect(user1).listForResale(1, resalePrice))
        .to.emit(et, "TicketListedForResale")
        .withArgs(1, resalePrice);

      // User2 buys the resale ticket
      const sellerBalBefore = await ethers.provider.getBalance(user1.address);

      await expect(
        et.connect(user2).buyResaleTicket(1, { value: resalePrice })
      )
        .to.emit(et, "TicketResold")
        .withArgs(1, user1.address, user2.address, resalePrice);

      // Seller should have received the resale price
      const sellerBalAfter = await ethers.provider.getBalance(user1.address);
      expect(sellerBalAfter - sellerBalBefore).to.equal(resalePrice);

      // Ownership transferred
      const ticket = await et.tickets(1);
      expect(ticket.owner).to.equal(user2.address);
      expect(ticket.forSale).to.equal(false);
    });
  });

  // -----------------------------------------------------------------------
  // 6. Permission failure — admin-only action
  // -----------------------------------------------------------------------
  describe("Permission failure", function () {
    it("should revert when a non-admin tries to create an event", async function () {
      const { et, user1 } = await loadFixture(deployFixture);

      await expect(
        et.connect(user1).createEvent("Hack Event", ethers.parseEther("0.01"), 10)
      ).to.be.revertedWith("Only admin can perform this action");
    });

    it("should revert when a non-admin tries to deactivate an event", async function () {
      const { et, user1 } = await loadFixture(deployFixture);

      await expect(
        et.connect(user1).deactivateEvent(1)
      ).to.be.revertedWith("Only admin can perform this action");
    });
  });

  // -----------------------------------------------------------------------
  // 7. Edge case — repeated or invalid state transitions
  // -----------------------------------------------------------------------
  describe("Edge cases — invalid state transitions", function () {
    it("should revert when listing a ticket that is already listed for resale", async function () {
      const { et, user1 } = await loadFixture(deployFixture);

      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });
      await et.connect(user1).listForResale(1, ethers.parseEther("0.02"));

      await expect(
        et.connect(user1).listForResale(1, ethers.parseEther("0.03"))
      ).to.be.revertedWith("Ticket already listed");
    });

    it("should revert when transferring a ticket that is listed for resale", async function () {
      const { et, user1, user2 } = await loadFixture(deployFixture);

      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });
      await et.connect(user1).listForResale(1, ethers.parseEther("0.02"));

      await expect(
        et.connect(user1).transferTicket(1, user2.address)
      ).to.be.revertedWith("Cancel resale listing first");
    });

    it("should revert when buying a ticket that is not for sale", async function () {
      const { et, user1, user2 } = await loadFixture(deployFixture);

      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });

      await expect(
        et.connect(user2).buyResaleTicket(1, { value: ethers.parseEther("0.01") })
      ).to.be.revertedWith("Ticket is not for sale");
    });
  });

  // -----------------------------------------------------------------------
  // 8. Final ownership after a sequence of actions
  // -----------------------------------------------------------------------
  describe("Ownership tracking after sequence of actions", function () {
    it("should correctly track ownership through buy → transfer → resale", async function () {
      const { et, user1, user2, user3 } = await loadFixture(deployFixture);

      // Step 1: user1 buys ticket for event 1
      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });
      expect((await et.tickets(1)).owner).to.equal(user1.address);

      // Step 2: user1 transfers ticket to user2
      await et.connect(user1).transferTicket(1, user2.address);
      expect((await et.tickets(1)).owner).to.equal(user2.address);

      // Step 3: user2 lists for resale
      await et.connect(user2).listForResale(1, ethers.parseEther("0.015"));

      // Step 4: user3 buys resale
      await et.connect(user3).buyResaleTicket(1, { value: ethers.parseEther("0.015") });
      expect((await et.tickets(1)).owner).to.equal(user3.address);

      // Final ownership arrays
      expect((await et.getTicketsByOwner(user1.address)).length).to.equal(0);
      expect((await et.getTicketsByOwner(user2.address)).length).to.equal(0);
      expect((await et.getTicketsByOwner(user3.address)).length).to.equal(1);
      expect((await et.getTicketsByOwner(user3.address))[0]).to.equal(1);
    });

    it("should track multiple tickets across multiple users correctly", async function () {
      const { et, user1, user2 } = await loadFixture(deployFixture);

      // user1 buys 2 tickets (events 1 and 2)
      await et.connect(user1).buyTicket(1, { value: ethers.parseEther("0.01") });
      await et.connect(user1).buyTicket(2, { value: ethers.parseEther("0.005") });

      // user2 buys 1 ticket (event 1)
      await et.connect(user2).buyTicket(1, { value: ethers.parseEther("0.01") });

      expect((await et.getTicketsByOwner(user1.address)).length).to.equal(2);
      expect((await et.getTicketsByOwner(user2.address)).length).to.equal(1);

      // user1 transfers ticket 1 to user2
      await et.connect(user1).transferTicket(1, user2.address);

      expect((await et.getTicketsByOwner(user1.address)).length).to.equal(1);
      expect((await et.getTicketsByOwner(user2.address)).length).to.equal(2);
    });
  });
});
