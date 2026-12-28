// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title HemaTrustAudit
 * @dev Tamper-evident, privacy-preserving audit trail for HemaTrust WBIT decision support.
 * 
 * STRICT PRIVACY GUARANTEE:
 * Absolutely NO patient medical data (names, MRNs, ages, CBC values, diagnoses) is stored on-chain.
 * Only pseudonymous sample references, model metadata, SHA-256 cryptographic hashes of canonical
 * verification payloads, pathway categories, and actor roles are anchored.
 */
contract HemaTrustAudit is AccessControl, ReentrancyGuard, Pausable {

    // --- Role Definitions ---
    bytes32 public constant SYSTEM_ROLE = keccak256("SYSTEM_ROLE");
    bytes32 public constant PATHOLOGIST_ROLE = keccak256("PATHOLOGIST_ROLE");
    bytes32 public constant LAB_TECHNICIAN_ROLE = keccak256("LAB_TECHNICIAN_ROLE");
    bytes32 public constant AUDITOR_ROLE = keccak256("AUDITOR_ROLE");

    // --- Data Structures ---
    struct VerificationEvent {
        bytes32 eventId;
        bytes32 sampleRef;
        bytes32 reportHash;       // SHA-256 hash of canonical off-chain payload
        string eventType;         // e.g. "AI_VERIFICATION_COMPLETED", "EMERGENCY_OVERRIDE"
        string modelVersion;      // e.g. "hema-v2.1"
        uint16 score;             // 0 to 1000 representing 0.0% to 100.0%
        bool hasScore;            // False for first-time baseline establishing patients
        string pathway;           // e.g. "ESTABLISHED_BASELINE_PROCEED", "FIRST_SAMPLE_BASELINE_ESTABLISHING"
        uint256 timestamp;
        address actor;
        string actorRole;
        string notes;
    }

    // Mapping: eventId => VerificationEvent
    mapping(bytes32 => VerificationEvent) private _verifications;

    // List of all recorded event IDs in chronological order
    bytes32[] private _eventIds;

    // --- Events ---
    event VerificationRecorded(
        bytes32 indexed eventId,
        bytes32 indexed sampleRef,
        bytes32 reportHash,
        string eventType,
        string modelVersion,
        uint16 score,
        bool hasScore,
        string pathway,
        string actorRole,
        address indexed actor,
        uint256 timestamp
    );

    event EmergencyOverrideRecorded(
        bytes32 indexed eventId,
        bytes32 indexed sampleRef,
        bytes32 reportHash,
        string reason,
        address indexed actor,
        uint256 timestamp
    );

    event ReviewRecorded(
        bytes32 indexed eventId,
        bytes32 indexed sampleRef,
        string notes,
        address indexed actor,
        uint256 timestamp
    );

    // --- Constructor ---
    constructor(address defaultAdmin) {
        require(defaultAdmin != address(0), "Admin address cannot be zero");
        _grantRole(DEFAULT_ADMIN_ROLE, defaultAdmin);
        _grantRole(SYSTEM_ROLE, defaultAdmin);
        _grantRole(PATHOLOGIST_ROLE, defaultAdmin);
        _grantRole(LAB_TECHNICIAN_ROLE, defaultAdmin);
        _grantRole(AUDITOR_ROLE, defaultAdmin);
    }

    // --- Main Verification Recording ---
    /**
     * @notice Records an automated or technician-initiated AI verification event.
     * @dev Only SYSTEM_ROLE or LAB_TECHNICIAN_ROLE accounts can record verification events.
     */
    function recordVerification(
        bytes32 eventId,
        bytes32 sampleRef,
        bytes32 reportHash,
        string calldata eventType,
        string calldata modelVersion,
        uint16 score,
        bool hasScore,
        string calldata pathway,
        string calldata actorRole,
        string calldata notes
    ) external nonReentrant whenNotPaused {
        require(
            hasRole(SYSTEM_ROLE, msg.sender) || hasRole(LAB_TECHNICIAN_ROLE, msg.sender),
            "Caller lacks system or technician role"
        );
        require(eventId != bytes32(0), "Invalid eventId");
        require(sampleRef != bytes32(0), "Invalid sampleRef");
        require(reportHash != bytes32(0), "Invalid reportHash");
        require(bytes(pathway).length > 0, "Pathway cannot be empty");
        require(_verifications[eventId].timestamp == 0, "Event ID already recorded");

        if (hasScore) {
            require(score <= 1000, "Score exceeds maximum scaled value of 1000 (100.0%)");
        }

        VerificationEvent memory newEvent = VerificationEvent({
            eventId: eventId,
            sampleRef: sampleRef,
            reportHash: reportHash,
            eventType: eventType,
            modelVersion: modelVersion,
            score: hasScore ? score : 0,
            hasScore: hasScore,
            pathway: pathway,
            timestamp: block.timestamp,
            actor: msg.sender,
            actorRole: actorRole,
            notes: notes
        });

        _verifications[eventId] = newEvent;
        _eventIds.push(eventId);

        emit VerificationRecorded(
            eventId,
            sampleRef,
            reportHash,
            eventType,
            modelVersion,
            hasScore ? score : 0,
            hasScore,
            pathway,
            actorRole,
            msg.sender,
            block.timestamp
        );
    }

    /**
     * @notice Records an emergency clinical override.
     * @dev Only PATHOLOGIST_ROLE or DEFAULT_ADMIN_ROLE accounts can execute emergency overrides.
     */
    function recordEmergencyOverride(
        bytes32 eventId,
        bytes32 sampleRef,
        bytes32 reportHash,
        string calldata reason
    ) external nonReentrant whenNotPaused {
        require(
            hasRole(PATHOLOGIST_ROLE, msg.sender) || hasRole(DEFAULT_ADMIN_ROLE, msg.sender),
            "Caller lacks Pathologist override role"
        );
        require(eventId != bytes32(0), "Invalid eventId");
        require(sampleRef != bytes32(0), "Invalid sampleRef");
        require(reportHash != bytes32(0), "Invalid reportHash");
        require(bytes(reason).length > 0, "Mandatory override reason required");
        require(_verifications[eventId].timestamp == 0, "Event ID already recorded");

        VerificationEvent memory overrideEvent = VerificationEvent({
            eventId: eventId,
            sampleRef: sampleRef,
            reportHash: reportHash,
            eventType: "EMERGENCY_OVERRIDE",
            modelVersion: "CLINICAL_OVERRIDE",
            score: 0,
            hasScore: false,
            pathway: "EMERGENCY_OVERRIDE",
            timestamp: block.timestamp,
            actor: msg.sender,
            actorRole: "PATHOLOGIST",
            notes: reason
        });

        _verifications[eventId] = overrideEvent;
        _eventIds.push(eventId);

        emit EmergencyOverrideRecorded(
            eventId,
            sampleRef,
            reportHash,
            reason,
            msg.sender,
            block.timestamp
        );
    }

    /**
     * @notice Records human clinician / technologist review notes.
     */
    function recordReview(
        bytes32 eventId,
        bytes32 sampleRef,
        bytes32 reportHash,
        string calldata notes,
        string calldata actorRole
    ) external nonReentrant whenNotPaused {
        require(
            hasRole(PATHOLOGIST_ROLE, msg.sender) || hasRole(LAB_TECHNICIAN_ROLE, msg.sender) || hasRole(DEFAULT_ADMIN_ROLE, msg.sender),
            "Caller lacks reviewer role"
        );
        require(eventId != bytes32(0), "Invalid eventId");
        require(_verifications[eventId].timestamp == 0, "Event ID already recorded");

        VerificationEvent memory reviewEvent = VerificationEvent({
            eventId: eventId,
            sampleRef: sampleRef,
            reportHash: reportHash,
            eventType: "PATHOLOGIST_REVIEW",
            modelVersion: "MANUAL_REVIEW",
            score: 0,
            hasScore: false,
            pathway: "ESTABLISHED_BASELINE_REVIEW",
            timestamp: block.timestamp,
            actor: msg.sender,
            actorRole: actorRole,
            notes: notes
        });

        _verifications[eventId] = reviewEvent;
        _eventIds.push(eventId);

        emit ReviewRecorded(eventId, sampleRef, notes, msg.sender, block.timestamp);
    }

    // --- Query & Reconciliation Views ---
    /**
     * @notice Retrieves full audit record for a given event ID.
     */
    function getVerification(bytes32 eventId) external view returns (VerificationEvent memory) {
        require(_verifications[eventId].timestamp != 0, "Verification event not found");
        return _verifications[eventId];
    }

    /**
     * @notice Cryptographic reconciliation helper: checks whether off-chain recomputed hash matches on-chain hash.
     */
    function verifyReportHash(bytes32 eventId, bytes32 expectedHash) external view returns (bool matches, bytes32 storedHash) {
        require(_verifications[eventId].timestamp != 0, "Verification event not found");
        storedHash = _verifications[eventId].reportHash;
        matches = (storedHash == expectedHash);
        return (matches, storedHash);
    }

    /**
     * @notice Returns total number of recorded verification events.
     */
    function totalEvents() external view returns (uint256) {
        return _eventIds.length;
    }

    /**
     * @notice Returns event ID at specified index.
     */
    function eventIdAtIndex(uint256 index) external view returns (bytes32) {
        require(index < _eventIds.length, "Index out of bounds");
        return _eventIds[index];
    }

    // --- Pause Controls ---
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
