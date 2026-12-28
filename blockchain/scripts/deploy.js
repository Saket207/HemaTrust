const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const network = hre.network.name;

  console.log(`====================================================`);
  console.log(`Deploying HemaTrustAudit to network: ${network}`);
  console.log(`Deployer address: ${deployer.address}`);
  console.log(`====================================================`);

  const HemaTrustAudit = await hre.ethers.getContractFactory("HemaTrustAudit");
  const contract = await HemaTrustAudit.deploy(deployer.address);
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  console.log(`HemaTrustAudit successfully deployed to: ${contractAddress}`);

  // Create deployment artifact
  const deploymentInfo = {
    network: network,
    chainId: (await hre.ethers.provider.getNetwork()).chainId.toString(),
    contractAddress: contractAddress,
    deployerAddress: deployer.address,
    deployedAt: new Date().toISOString(),
    systemRole: await contract.SYSTEM_ROLE(),
    pathologistRole: await contract.PATHOLOGIST_ROLE(),
    labTechnicianRole: await contract.LAB_TECHNICIAN_ROLE(),
    auditorRole: await contract.AUDITOR_ROLE(),
  };

  // Ensure directories exist
  const deployDir = path.join(__dirname, "../deployments");
  const backendAbiDir = path.join(__dirname, "../../backend/app/blockchain/abi");
  
  if (!fs.existsSync(deployDir)) fs.mkdirSync(deployDir, { recursive: true });
  if (!fs.existsSync(backendAbiDir)) fs.mkdirSync(backendAbiDir, { recursive: true });

  fs.writeFileSync(
    path.join(deployDir, `${network}.json`),
    JSON.stringify(deploymentInfo, null, 2)
  );

  // Export contract artifact (ABI + address) for backend & frontend usage
  const artifact = await hre.artifacts.readArtifact("HemaTrustAudit");
  const backendArtifact = {
    contractAddress: contractAddress,
    network: network,
    abi: artifact.abi,
  };

  fs.writeFileSync(
    path.join(backendAbiDir, "HemaTrustAudit.json"),
    JSON.stringify(backendArtifact, null, 2)
  );

  console.log(`Saved deployment artifact to: deployments/${network}.json`);
  console.log(`Exported ABI and address to backend/app/blockchain/abi/HemaTrustAudit.json`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
