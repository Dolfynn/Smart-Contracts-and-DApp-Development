const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  loadFixture,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("VendingMachine", function () {
  // Shared fixture: deploy the contract once and snapshot for each test
  async function deployVendingMachineFixture() {
    const [owner, buyer1, buyer2] = await ethers.getSigners();
    const VendingMachine = await ethers.getContractFactory("VendingMachine");
    const vm = await VendingMachine.deploy();

    return { vm, owner, buyer1, buyer2 };
  }

  // -----------------------------------------------------------------------
  // Deployment
  // -----------------------------------------------------------------------
  describe("Deployment", function () {
    it("should set the deployer as owner", async function () {
      const { vm, owner } = await loadFixture(deployVendingMachineFixture);
      expect(await vm.owner()).to.equal(owner.address);
    });

    it("should initialize with 3 products", async function () {
      const { vm } = await loadFixture(deployVendingMachineFixture);
      expect(await vm.productCount()).to.equal(3);
    });
  });

  // -----------------------------------------------------------------------
  // 1. Successful purchase
  // -----------------------------------------------------------------------
  describe("Successful purchase", function () {
    it("should allow a user to buy a product with exact payment", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      // Product 1 = Water Bottle, price 0.001 ETH
      const price = ethers.parseEther("0.001");

      await expect(
        vm.connect(buyer1).purchase(1, 1, { value: price })
      )
        .to.emit(vm, "ItemPurchased")
        .withArgs(1, 1, buyer1.address, 1, price);

      // Stock should decrease by 1
      const [name, , stock] = await vm.getProduct(1);
      expect(name).to.equal("Water Bottle");
      expect(stock).to.equal(49);

      // Buyer should own the purchase
      const owned = await vm.getPurchasesByBuyer(buyer1.address);
      expect(owned.length).to.equal(1);
    });

    it("should allow buying multiple units at once", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      const price = ethers.parseEther("0.003"); // 3 x 0.001
      await vm.connect(buyer1).purchase(1, 3, { value: price });

      const [, , stock] = await vm.getProduct(1);
      expect(stock).to.equal(47);

      const owned = await vm.getPurchasesByBuyer(buyer1.address);
      expect(owned.length).to.equal(3);
    });

    it("should refund overpayment", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      const price = ethers.parseEther("0.001");
      const overpay = ethers.parseEther("0.005");

      const balanceBefore = await ethers.provider.getBalance(buyer1.address);
      const tx = await vm.connect(buyer1).purchase(1, 1, { value: overpay });
      const receipt = await tx.wait();
      const gasCost = receipt.gasUsed * receipt.gasPrice;
      const balanceAfter = await ethers.provider.getBalance(buyer1.address);

      // Buyer should have paid only the item price + gas, not the full overpay
      expect(balanceBefore - balanceAfter - gasCost).to.equal(price);
    });
  });

  // -----------------------------------------------------------------------
  // 2. Failed purchase — insufficient payment
  // -----------------------------------------------------------------------
  describe("Failed purchase — insufficient payment", function () {
    it("should revert when payment is less than the price", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      const lowPayment = ethers.parseEther("0.0001");
      await expect(
        vm.connect(buyer1).purchase(1, 1, { value: lowPayment })
      ).to.be.revertedWith("Insufficient payment");
    });
  });

  // -----------------------------------------------------------------------
  // 3. Failed purchase — out of stock
  // -----------------------------------------------------------------------
  describe("Failed purchase — out of stock", function () {
    it("should revert when buying more units than available stock", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      // Energy Drink has stock = 20, try to buy 21
      const totalCost = ethers.parseEther("0.063"); // 21 * 0.003
      await expect(
        vm.connect(buyer1).purchase(3, 21, { value: totalCost })
      ).to.be.revertedWith("Not enough stock");
    });
  });

  // -----------------------------------------------------------------------
  // 4. Permission failure — non-admin tries to restock
  // -----------------------------------------------------------------------
  describe("Permission failure", function () {
    it("should revert when a non-owner tries to restock", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      await expect(
        vm.connect(buyer1).restock(1, 10)
      ).to.be.revertedWith("Only the owner can perform this action");
    });

    it("should revert when a non-owner tries to add a product", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      await expect(
        vm.connect(buyer1).addProduct("Chips", ethers.parseEther("0.001"), 10)
      ).to.be.revertedWith("Only the owner can perform this action");
    });

    it("should revert when a non-owner tries to withdraw funds", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      await expect(
        vm.connect(buyer1).withdrawFunds()
      ).to.be.revertedWith("Only the owner can perform this action");
    });
  });

  // -----------------------------------------------------------------------
  // 5. State changes after a successful transaction
  // -----------------------------------------------------------------------
  describe("State changes after transaction", function () {
    it("should correctly update stock, purchaseCount, and ownership after purchase", async function () {
      const { vm, buyer1, buyer2 } = await loadFixture(
        deployVendingMachineFixture
      );

      // Initial state
      expect(await vm.purchaseCount()).to.equal(0);
      const [, , stockBefore] = await vm.getProduct(2);
      expect(stockBefore).to.equal(30); // Chocolate Bar

      // Buyer1 buys 2 Chocolate Bars
      const price = ethers.parseEther("0.004"); // 2 * 0.002
      await vm.connect(buyer1).purchase(2, 2, { value: price });

      expect(await vm.purchaseCount()).to.equal(2);
      const [, , stockAfter] = await vm.getProduct(2);
      expect(stockAfter).to.equal(28);

      // Verify purchase record
      const purchase1 = await vm.purchases(1);
      expect(purchase1.productId).to.equal(2);
      expect(purchase1.buyer).to.equal(buyer1.address);

      // Buyer2 buys 1 Water Bottle
      await vm
        .connect(buyer2)
        .purchase(1, 1, { value: ethers.parseEther("0.001") });

      expect(await vm.purchaseCount()).to.equal(3);

      // Buyer1 owns 2 purchases, buyer2 owns 1
      const b1 = await vm.getPurchasesByBuyer(buyer1.address);
      const b2 = await vm.getPurchasesByBuyer(buyer2.address);
      expect(b1.length).to.equal(2);
      expect(b2.length).to.equal(1);
    });

    it("should update contract balance after purchase", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      const price = ethers.parseEther("0.001");
      await vm.connect(buyer1).purchase(1, 1, { value: price });

      const contractBalance = await ethers.provider.getBalance(
        await vm.getAddress()
      );
      expect(contractBalance).to.equal(price);
    });
  });

  // -----------------------------------------------------------------------
  // Admin operations
  // -----------------------------------------------------------------------
  describe("Admin operations", function () {
    it("should allow the owner to restock and emit event", async function () {
      const { vm, owner } = await loadFixture(deployVendingMachineFixture);

      await expect(vm.connect(owner).restock(1, 25))
        .to.emit(vm, "ProductRestocked")
        .withArgs(1, 25, 75);

      const [, , stock] = await vm.getProduct(1);
      expect(stock).to.equal(75);
    });

    it("should allow the owner to add a new product", async function () {
      const { vm, owner } = await loadFixture(deployVendingMachineFixture);

      await expect(
        vm.connect(owner).addProduct("Chips", ethers.parseEther("0.0015"), 40)
      )
        .to.emit(vm, "ProductAdded")
        .withArgs(4, "Chips", ethers.parseEther("0.0015"), 40);

      expect(await vm.productCount()).to.equal(4);
    });

    it("should allow the owner to withdraw funds", async function () {
      const { vm, owner, buyer1 } = await loadFixture(
        deployVendingMachineFixture
      );

      // First make a purchase so there are funds
      await vm
        .connect(buyer1)
        .purchase(1, 1, { value: ethers.parseEther("0.001") });

      const balanceBefore = await ethers.provider.getBalance(owner.address);
      const tx = await vm.connect(owner).withdrawFunds();
      const receipt = await tx.wait();
      const gasCost = receipt.gasUsed * receipt.gasPrice;
      const balanceAfter = await ethers.provider.getBalance(owner.address);

      expect(balanceAfter - balanceBefore + gasCost).to.equal(
        ethers.parseEther("0.001")
      );
    });
  });

  // -----------------------------------------------------------------------
  // Edge cases
  // -----------------------------------------------------------------------
  describe("Edge cases", function () {
    it("should revert when purchasing a non-existent product", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      await expect(
        vm.connect(buyer1).purchase(99, 1, { value: ethers.parseEther("1") })
      ).to.be.revertedWith("Product does not exist");
    });

    it("should revert when purchasing with quantity 0", async function () {
      const { vm, buyer1 } = await loadFixture(deployVendingMachineFixture);

      await expect(
        vm.connect(buyer1).purchase(1, 0, { value: ethers.parseEther("1") })
      ).to.be.revertedWith("Quantity must be at least 1");
    });
  });
});
