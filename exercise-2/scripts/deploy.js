const hre = require("hardhat");

async function main() {
  const EventTicket = await hre.ethers.getContractFactory("EventTicket");
  const et = await EventTicket.deploy();
  await et.waitForDeployment();

  const address = await et.getAddress();
  console.log("EventTicket deployed to:", address);

  const count = await et.eventCount();
  for (let i = 1; i <= count; i++) {
    const [name, price, max, sold, active] = await et.getEvent(i);
    console.log(
      `  Event ${i}: ${name} — ${hre.ethers.formatEther(price)} ETH — ${sold}/${max} sold — Active: ${active}`
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
