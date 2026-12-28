const { expect } = require("chai");
const { ethers } = require("hardhat");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

describe("HemaTrustAudit Smart Contract", function () {
  let contract;
  let admin, systemWorker, pathologist, technician, unauthorizedUser, auditor;
  let SYSTEM_ROLE, PATHOLOGIST_ROLE, LAB_TECHNICIAN_ROLE, AUDITOR_ROLE;

  const mockEventId1 = ethers.keccak256(ethers.toUtf8Bytes("event-uuid-001"));
  const mockEventId2 = ethers.keccak256(ethers.toUtf8Bytes("event-uuid-002"));
  const mockSampleRef = ethers.keccak256(ethers.toUtf8Bytes("pseudonymous-sample-ref-999"));
  const mockReportHash = ethers.sha256(ethers.toUtf8Bytes("canonical-verification-payload-json"));

  beforeEach(async function () {
    [admin, systemWorker, pathologist, technician, unauthorizedUser, auditor] = await ethers.getSigners();

    const HemaTrustAudit = await ethers.getContractFactory("HemaTrustAudit");
    contract = await HemaTrustAudit.deploy(admin.address);
    await contract.waitForDeployment();

    SYSTEM_ROLE = await contract.SYSTEM_ROLE();
    PATHOLOGIST_ROLE = await contract.PATHOLOGIST_ROLE();
    LAB_TECHNICIAN_ROLE = await contract.LAB_TECHNICIAN_ROLE();
    AUDITOR_ROLE = await contract.AUDITOR_ROLE();

    // Grant roles
    await contract.connect(admin).grantRole(SYSTEM_ROLE, systemWorker.address);
    await contract.connect(admin).grantRole(PATHOLOGIST_ROLE, pathologist.address);
    await contract.connect(admin).grantRole(LAB_TECHNICIAN_ROLE, technician.address);
    await contract.connect(admin).grantRole(AUDITOR_ROLE, auditor.address);
  });

  // Test 1: Authorized account can record a verification event
  it("Test 1: Authorized system worker can record a verification event", async function () {
    await expect(
      contract.connect(systemWorker).recordVerification(
        mockEventId1,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "hema-v2.1",
        950, // 95.0%
        true,
        "ESTABLISHED_BASELINE_PROCEED",
        "SYSTEM_WORKER",
        "Automated pass"
      )
    ).to.not.be.reverted;

    const event = await contract.getVerification(mockEventId1);
    expect(event.eventId).to.equal(mockEventId1);
    expect(event.sampleRef).to.equal(mockSampleRef);
    expect(event.reportHash).to.equal(mockReportHash);
    expect(event.score).to.equal(950);
    expect(event.hasScore).to.be.true;
    expect(event.pathway).to.equal("ESTABLISHED_BASELINE_PROCEED");
    expect(event.actor).to.equal(systemWorker.address);
  });

  // Test 2: Unauthorized account cannot execute emergency override
  it("Test 2: Unauthorized account cannot execute emergency override", async function () {
    await expect(
      contract.connect(unauthorizedUser).recordEmergencyOverride(
        mockEventId1,
        mockSampleRef,
        mockReportHash,
        "Attempted override without role"
      )
    ).to.be.revertedWith("Caller lacks Pathologist override role");
  });

  // Test 3: Correct event fields are emitted
  it("Test 3: Emits VerificationRecorded event with exact parameters", async function () {
    await expect(
      contract.connect(systemWorker).recordVerification(
        mockEventId1,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "hema-v2.1",
        880,
        true,
        "ESTABLISHED_BASELINE_PROCEED",
        "SYSTEM",
        "Verified"
      )
    )
      .to.emit(contract, "VerificationRecorded")
      .withArgs(
        mockEventId1,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "hema-v2.1",
        880,
        true,
        "ESTABLISHED_BASELINE_PROCEED",
        "SYSTEM",
        systemWorker.address,
        anyValue // block timestamp, set by the chain
      );
  });

  // Test 4: Established high-score event is recorded correctly
  it("Test 4: Established high-score event is recorded correctly", async function () {
    await contract.connect(systemWorker).recordVerification(
      mockEventId1,
      mockSampleRef,
      mockReportHash,
      "AI_VERIFICATION_COMPLETED",
      "hema-v2.1",
      992, // 99.2%
      true,
      "ESTABLISHED_BASELINE_PROCEED",
      "SYSTEM",
      "Clear normal match"
    );

    const record = await contract.getVerification(mockEventId1);
    expect(record.pathway).to.equal("ESTABLISHED_BASELINE_PROCEED");
    expect(record.score).to.equal(992);
    expect(record.hasScore).to.be.true;
  });

  // Test 5: Established critical mismatch event is recorded correctly
  it("Test 5: Established critical mismatch event is recorded correctly", async function () {
    const swapEventId = ethers.keccak256(ethers.toUtf8Bytes("event-swap-005"));
    await contract.connect(systemWorker).recordVerification(
      swapEventId,
      mockSampleRef,
      mockReportHash,
      "AI_VERIFICATION_COMPLETED",
      "hema-v2.1",
      334, // 33.4%
      true,
      "ESTABLISHED_BASELINE_MISMATCH",
      "SYSTEM",
      "Acute MCV shift of +24.0 fL detected"
    );

    const record = await contract.getVerification(swapEventId);
    expect(record.pathway).to.equal("ESTABLISHED_BASELINE_MISMATCH");
    expect(record.score).to.equal(334);
    expect(record.hasScore).to.be.true;
  });

  // Test 6: First-time patient event is recorded with FIRST_SAMPLE_BASELINE_ESTABLISHING and hasScore = false
  it("Test 6: First-time patient recorded with FIRST_SAMPLE_BASELINE_ESTABLISHING and hasScore=false", async function () {
    const firstTimeId = ethers.keccak256(ethers.toUtf8Bytes("event-firsttime-006"));
    await contract.connect(systemWorker).recordVerification(
      firstTimeId,
      mockSampleRef,
      mockReportHash,
      "BASELINE_INITIALIZED",
      "hema-v2.1",
      0, // Ignored because hasScore is false
      false, // Explicitly no score
      "FIRST_SAMPLE_BASELINE_ESTABLISHING",
      "SYSTEM",
      "Initial seed sample - Plausibility checks passed"
    );

    const record = await contract.getVerification(firstTimeId);
    expect(record.pathway).to.equal("FIRST_SAMPLE_BASELINE_ESTABLISHING");
    expect(record.hasScore).to.be.false;
    expect(record.score).to.equal(0);
  });

  // Test 7: First-time patient event is NOT treated as a mismatch
  it("Test 7: First-time patient is NOT treated as ESTABLISHED_BASELINE_MISMATCH", async function () {
    const firstTimeId = ethers.keccak256(ethers.toUtf8Bytes("event-firsttime-007"));
    await contract.connect(systemWorker).recordVerification(
      firstTimeId,
      mockSampleRef,
      mockReportHash,
      "BASELINE_INITIALIZED",
      "hema-v2.1",
      0,
      false,
      "FIRST_SAMPLE_BASELINE_ESTABLISHING",
      "SYSTEM",
      "Establishing baseline"
    );

    const record = await contract.getVerification(firstTimeId);
    expect(record.pathway).to.not.equal("ESTABLISHED_BASELINE_MISMATCH");
    expect(record.pathway).to.equal("FIRST_SAMPLE_BASELINE_ESTABLISHING");
  });

  // Test 8: Confound event is recorded as CONFOUND_FLAGGED rather than mismatch
  it("Test 8: Confound event is recorded as CONFOUND_FLAGGED", async function () {
    const confoundId = ethers.keccak256(ethers.toUtf8Bytes("event-confound-008"));
    await contract.connect(systemWorker).recordVerification(
      confoundId,
      mockSampleRef,
      mockReportHash,
      "AI_VERIFICATION_COMPLETED",
      "hema-v2.1",
      651, // 65.1%
      true,
      "CONFOUND_FLAGGED",
      "SYSTEM",
      "Recent PRBC transfusion reported - Delta within expected infusion range"
    );

    const record = await contract.getVerification(confoundId);
    expect(record.pathway).to.equal("CONFOUND_FLAGGED");
    expect(record.score).to.equal(651);
  });

  // Test 9: Unauthorized emergency override is rejected
  it("Test 9: Unauthorized account cannot execute emergency override", async function () {
    const overrideId = ethers.keccak256(ethers.toUtf8Bytes("event-override-009"));
    await expect(
      contract.connect(unauthorizedUser).recordEmergencyOverride(
        overrideId,
        mockSampleRef,
        mockReportHash,
        "Doctor ordered release"
      )
    ).to.be.revertedWith("Caller lacks Pathologist override role");
  });

  // Test 10: Authorized emergency override is recorded with mandatory reason
  it("Test 10: Authorized Pathologist can record emergency override with reason", async function () {
    const overrideId = ethers.keccak256(ethers.toUtf8Bytes("event-override-010"));
    const reason = "STAT clinical need - Emergency trauma release authorized by Dr. Smith";

    await expect(
      contract.connect(pathologist).recordEmergencyOverride(
        overrideId,
        mockSampleRef,
        mockReportHash,
        reason
      )
    )
      .to.emit(contract, "EmergencyOverrideRecorded")
      .withArgs(
        overrideId,
        mockSampleRef,
        mockReportHash,
        reason,
        pathologist.address,
        anyValue // block timestamp, set by the chain
      );

    const record = await contract.getVerification(overrideId);
    expect(record.pathway).to.equal("EMERGENCY_OVERRIDE");
    expect(record.notes).to.equal(reason);
    expect(record.actorRole).to.equal("PATHOLOGIST");
    expect(record.hasScore).to.be.false;
  });

  // Test 11: Duplicate event handling reverts when eventId is repeated
  it("Test 11: Duplicate eventId is rejected", async function () {
    await contract.connect(systemWorker).recordVerification(
      mockEventId1,
      mockSampleRef,
      mockReportHash,
      "AI_VERIFICATION_COMPLETED",
      "hema-v2.1",
      900,
      true,
      "ESTABLISHED_BASELINE_PROCEED",
      "SYSTEM",
      "First write"
    );

    await expect(
      contract.connect(systemWorker).recordVerification(
        mockEventId1,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "hema-v2.1",
        900,
        true,
        "ESTABLISHED_BASELINE_PROCEED",
        "SYSTEM",
        "Attempted overwrite"
      )
    ).to.be.revertedWith("Event ID already recorded");
  });

  // Test 12: Invalid inputs are rejected
  it("Test 12: Rejects invalid inputs (zero bytes32, empty pathway, empty override reason, score > 1000)", async function () {
    const zeroBytes = ethers.ZeroHash;

    // Zero eventId
    await expect(
      contract.connect(systemWorker).recordVerification(
        zeroBytes,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "hema-v2.1",
        900,
        true,
        "ESTABLISHED_BASELINE_PROCEED",
        "SYSTEM",
        ""
      )
    ).to.be.revertedWith("Invalid eventId");

    // Empty pathway
    await expect(
      contract.connect(systemWorker).recordVerification(
        mockEventId2,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "hema-v2.1",
        900,
        true,
        "", // Empty pathway
        "SYSTEM",
        ""
      )
    ).to.be.revertedWith("Pathway cannot be empty");

    // Score > 1000
    await expect(
      contract.connect(systemWorker).recordVerification(
        mockEventId2,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "hema-v2.1",
        1001, // > 1000
        true,
        "ESTABLISHED_BASELINE_PROCEED",
        "SYSTEM",
        ""
      )
    ).to.be.revertedWith("Score exceeds maximum scaled value of 1000 (100.0%)");

    // Empty override reason
    await expect(
      contract.connect(pathologist).recordEmergencyOverride(
        mockEventId2,
        mockSampleRef,
        mockReportHash,
        "" // Empty reason
      )
    ).to.be.revertedWith("Mandatory override reason required");
  });

  // Reconciliation view test
  it("Test Cryptographic Reconciliation View helper verifyReportHash", async function () {
    await contract.connect(systemWorker).recordVerification(
      mockEventId1,
      mockSampleRef,
      mockReportHash,
      "AI_VERIFICATION_COMPLETED",
      "hema-v2.1",
      950,
      true,
      "ESTABLISHED_BASELINE_PROCEED",
      "SYSTEM",
      "Reconciliation test"
    );

    // Matching hash
    const [matches, storedHash] = await contract.verifyReportHash(mockEventId1, mockReportHash);
    expect(matches).to.be.true;
    expect(storedHash).to.equal(mockReportHash);

    // Mismatched (tampered) hash
    const tamperedHash = ethers.sha256(ethers.toUtf8Bytes("tampered-data"));
    const [matchesTampered, storedHashTampered] = await contract.verifyReportHash(mockEventId1, tamperedHash);
    expect(matchesTampered).to.be.false;
    expect(storedHashTampered).to.equal(mockReportHash);
  });

  it("Test 14: Account without system or technician role cannot write verification records", async function () {
    await expect(
      contract.connect(unauthorizedUser).recordVerification(
        mockEventId2,
        mockSampleRef,
        mockReportHash,
        "AI_VERIFICATION_COMPLETED",
        "identity-lr-v3.0",
        990,
        true,
        "ESTABLISHED_BASELINE_PROCEED",
        "SYSTEM_WORKER",
        "fake record"
      )
    ).to.be.revertedWith("Caller lacks system or technician role");
  });
});
