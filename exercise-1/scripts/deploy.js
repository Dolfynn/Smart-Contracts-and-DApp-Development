const hre = require("hardhat");

async function main() {
  const VendingMachine = await hre.ethers.getContractFactory("VendingMachine");
  const vm = await VendingMachine.deploy();
  await vm.waitForDeployment();

  const address = await vm.getAddress();
  console.log("VendingMachine deployed to:", address);

  // Print initial products
  const count = await vm.productCount();
  for (let i = 1; i <= count; i++) {
    const [name, price, stock] = await vm.getProduct(i);
    console.log(
      `  Product ${i}: ${name} — ${hre.ethers.formatEther(price)} ETH — Stock: ${stock}`
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
