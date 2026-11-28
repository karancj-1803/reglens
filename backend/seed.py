"""Seed the mock policy handbook and control register (PRD section 8, sample data plan).

Run:  python seed.py            first-time load
      python seed.py --reset    replace policies/controls and clear mappings + actions (obligations kept)
Writes data/control_register.xlsx and data/policies/*.md, then loads both into the DB.

The handbook is sized to the real circulars in data/circulars (RBI IT Governance Directions,
IRDAI Information and Cyber Security Guidelines) so most findings come out Covered or Partial.
Gaps are deliberate, so the demo shows real findings:
  - Incident response is internal-only: no regulator or Data Protection Board reporting  -> Gap
  - VAPT is annual and internal-only while IRDAI wants six-monthly + external assurance   -> Partial
  - No source-code escrow, teleworking, data-migration, cloud or social-media controls   -> Gap
  - No DPDP children's-data, consent-manager or 1-year log-retention controls             -> Gap
  - Outsourcing covers approval and audit-on-request, not continuous monitoring           -> Partial
  - Only a Board-level "IT Steering Committee", not a Board IT Strategy Committee          -> Partial
"""
import sys

import pandas as pd

import audit
import config
from models import Action, Control, Mapping, Policy, SessionLocal, init_db

POLICIES = [
    ("Information Security Policy", "IS-1 Governance",
     "The Board approves the information security policy annually. The CISO reports to the Board "
     "risk committee each quarter. An IT Steering Committee oversees IT strategy."),
    ("Information Security Policy", "IS-2 Access Control",
     "Access is granted on least privilege, reviewed quarterly, and revoked within 24 hours of exit. "
     "Privileged access requires multi-factor authentication."),
    ("Information Security Policy", "IS-3 Policy Review",
     "Information security and cyber security policies are reviewed by the CISO annually and "
     "re-approved by the Board."),
    ("Information Security Policy", "IS-4 Roles",
     "A CISO is appointed, reports to the Chief Risk Officer and is independent of IT operations. "
     "The Chief Technology Officer acts as head of IT."),
    ("Information Security Policy", "IS-5 Data Classification",
     "Information is classified Public, Internal or Confidential. Data loss prevention tools "
     "monitor email egress for Confidential data."),
    ("Risk Management Policy", "RM-1 IT Risk Assessment",
     "IT risk assessments follow the approved methodology and run annually. Risks are recorded in "
     "the risk register and reported to the Risk Committee."),
    ("Risk Management Policy", "RM-2 Exceptions",
     "Exceptions to policy require written risk acceptance by the CISO before they take effect."),
    ("Change and Patch Management Policy", "CM-1 Change Control",
     "Changes follow Change Advisory Board approval. Emergency changes are ratified within 2 working days."),
    ("Change and Patch Management Policy", "CM-2 Patching",
     "Critical security patches are tested and applied within 30 days of release."),
    ("Incident Response Policy", "IR-1 Internal Escalation",
     "Security incidents are logged and escalated to the CISO within 4 hours. Root-cause analysis is "
     "completed within 10 working days. Escalation to external parties is at management discretion."),
    ("Incident Response Policy", "IR-2 Monitoring",
     "A Security Operations Centre monitors critical systems 24x7. Security logs are retained for 90 days."),
    ("Vulnerability & Audit Policy", "VA-1 Testing",
     "Vulnerability assessment and penetration testing of internet-facing systems is performed annually "
     "by an internal team. Internal audit reviews IS controls once a year."),
    ("Vulnerability & Audit Policy", "VA-2 IS Audit",
     "Internal Audit runs a risk-based IS audit plan each year. Findings are tracked to closure."),
    ("Vulnerability & Audit Policy", "AC-1 Audit Committee",
     "The Audit Committee of the Board reviews internal audit and IS audit reports every quarter."),
    ("Data Privacy Policy", "DP-1 Notice and Consent",
     "Personal data is collected with a privacy notice and recorded consent. Customers may request "
     "access or correction through the grievance channel."),
    ("Data Privacy Policy", "DP-2 Retention",
     "Customer records are retained for the period required by the business and purged on request "
     "where no legal hold applies."),
    ("Data Privacy Policy", "DP-3 Breach Handling",
     "Personal data breaches are handled as security incidents under the Incident Response Policy."),
    ("Third-Party Risk Policy", "TP-1 Onboarding",
     "Vendors undergo due diligence and security questionnaires before onboarding. Contracts include "
     "confidentiality clauses."),
    ("Third-Party Risk Policy", "TP-2 Outsourcing",
     "Material outsourcing needs Board approval. Vendors may be audited on request."),
    ("Business Continuity Policy", "BC-1 DR Testing",
     "Disaster recovery plans are tested annually. Recovery time objectives are defined for critical "
     "systems."),
    ("Business Continuity Policy", "BC-2 Crisis Management",
     "A crisis management team is convened by the Chief Operating Officer during major incidents."),
    ("Business Continuity Policy", "BC-3 Backup",
     "Backups of critical systems are taken daily and restore-tested quarterly."),
    ("Grievance Handling Policy", "GH-1 Complaints",
     "Complaints are acknowledged within 3 working days and resolved within 30 days."),
    ("Human Resources Security Policy", "HR-1 Awareness and Screening",
     "Staff complete security awareness training annually. Background verification is done at hiring."),
    ("Physical Security Policy", "PS-1 Premises",
     "Data centres use badge access and CCTV retained for 30 days. A visitor log is maintained."),
    ("Cryptography Policy", "EN-1 Encryption",
     "Customer data is encrypted in transit with TLS. Databases holding Confidential data are "
     "encrypted at rest."),
]

# name, description, owner, system, policy section it links to
CONTROLS = [
    ("Board policy approval", "Board approves IS policy annually and minutes the approval.", "Compliance", "GRC Register", "IS-1 Governance"),
    ("CISO quarterly reporting", "CISO presents risk dashboard to Board risk committee quarterly.", "IT Security", "Board Pack", "IS-1 Governance"),
    ("IT Steering Committee", "Quarterly committee with IT and business heads reviewing IT strategy.", "Operations", "Committee Charter", "IS-1 Governance"),
    ("Quarterly access review", "Managers recertify user access every quarter.", "IT Security", "IAM", "IS-2 Access Control"),
    ("Leaver access revocation", "Accounts disabled within 24 hours of HR exit notice.", "HR", "HRMS + IAM", "IS-2 Access Control"),
    ("Privileged MFA", "MFA enforced for all admin and privileged accounts.", "IT Security", "IAM", "IS-2 Access Control"),
    ("Annual policy review", "CISO reviews IS and cyber policies each year and sends them for Board re-approval.", "IT Security", "GRC Register", "IS-3 Policy Review"),
    ("CISO appointment and independence", "CISO appointed by the Board, reporting to the CRO, not responsible for IT operations.", "IT Security", "Org Chart", "IS-4 Roles"),
    ("Head of IT designation", "CTO formally designated as head of IT with documented responsibilities.", "HR", "HRMS", "IS-4 Roles"),
    ("Data classification scheme", "Information assets labelled Public, Internal or Confidential with defined handling rules.", "IT Security", "Asset Register", "IS-5 Data Classification"),
    ("DLP email egress monitoring", "Data loss prevention rules block or flag Confidential data leaving by email.", "IT Security", "DLP", "IS-5 Data Classification"),
    ("Annual IT risk assessment", "IT risk assessment each year per the approved methodology.", "Risk Management", "Risk Tool", "RM-1 IT Risk Assessment"),
    ("Risk register reporting", "IT risks recorded in the register and reported to the Risk Committee.", "Risk Management", "Risk Tool", "RM-1 IT Risk Assessment"),
    ("Policy exception approval", "Written risk acceptance by the CISO before any policy exception.", "Risk Management", "GRC Register", "RM-2 Exceptions"),
    ("Change Advisory Board", "All production changes approved by the Change Advisory Board.", "Operations", "ITSM", "CM-1 Change Control"),
    ("Emergency change ratification", "Emergency changes ratified within 2 working days.", "Operations", "ITSM", "CM-1 Change Control"),
    ("Critical patching within 30 days", "Critical security patches tested and applied within 30 days of release.", "IT Security", "Patch Tool", "CM-2 Patching"),
    ("Incident logging and escalation", "Incidents logged in ticketing and escalated to CISO within 4 hours.", "IT Security", "SIEM", "IR-1 Internal Escalation"),
    ("Incident root-cause analysis", "RCA completed within 10 working days of closure.", "IT Security", "Ticketing", "IR-1 Internal Escalation"),
    ("24x7 SOC monitoring", "Security Operations Centre monitors critical systems around the clock.", "IT Security", "SIEM", "IR-2 Monitoring"),
    ("Log retention 90 days", "Security logs retained for 90 days.", "IT Security", "SIEM", "IR-2 Monitoring"),
    ("Annual VAPT", "Internal team runs vulnerability assessment and penetration test once a year.", "IT Security", "Scanner", "VA-1 Testing"),
    ("Annual IS internal audit", "Internal audit reviews IS controls once a year.", "Internal Audit", "Audit Tool", "VA-1 Testing"),
    ("Risk-based IS audit plan", "Annual IS audit plan prioritised by risk.", "Internal Audit", "Audit Tool", "VA-2 IS Audit"),
    ("Audit finding tracking", "IS audit findings tracked to closure with owners and dates.", "Internal Audit", "Audit Tool", "VA-2 IS Audit"),
    ("Audit Committee review", "Audit Committee of the Board reviews audit reports quarterly.", "Compliance", "Board Pack", "AC-1 Audit Committee"),
    ("Privacy notice and consent capture", "Notice displayed at collection; consent stored with timestamp.", "Data Protection Office", "CRM", "DP-1 Notice and Consent"),
    ("Data subject request handling", "Access and correction requests handled via grievance channel.", "Data Protection Office", "Grievance Tool", "DP-1 Notice and Consent"),
    ("Customer record purge", "Records purged on request when no legal hold applies.", "Operations", "Core Banking", "DP-2 Retention"),
    ("Breach handling as incident", "Personal data breaches triaged through the security incident process.", "Data Protection Office", "Ticketing", "DP-3 Breach Handling"),
    ("Vendor due diligence", "Security questionnaire and due diligence before onboarding.", "Legal", "Vendor Portal", "TP-1 Onboarding"),
    ("Vendor confidentiality clauses", "Standard confidentiality clauses in all vendor contracts.", "Legal", "Contract Repo", "TP-1 Onboarding"),
    ("Outsourcing Board approval", "Board approves every material outsourcing arrangement.", "Legal", "Board Pack", "TP-2 Outsourcing"),
    ("Vendor audit on request", "Right to audit vendors, exercised on request.", "Legal", "Contract Repo", "TP-2 Outsourcing"),
    ("Annual DR test", "Full disaster recovery failover test once a year.", "Operations", "DR Site", "BC-1 DR Testing"),
    ("Critical system RTO register", "RTO documented for each critical system.", "Operations", "CMDB", "BC-1 DR Testing"),
    ("Crisis management team", "COO convenes the crisis management team during major incidents.", "Operations", "Crisis Plan", "BC-2 Crisis Management"),
    ("Backup and restore testing", "Daily backups of critical systems with quarterly restore tests.", "Operations", "Backup Tool", "BC-3 Backup"),
    ("Complaint SLA tracking", "Complaints acknowledged in 3 days, resolved in 30.", "Compliance", "Grievance Tool", "GH-1 Complaints"),
    ("Security awareness training", "All staff complete security awareness training each year.", "HR", "LMS", "HR-1 Awareness and Screening"),
    ("Background verification", "Background checks completed before joining.", "HR", "HRMS", "HR-1 Awareness and Screening"),
    ("Data centre physical access", "Badge-controlled access and a visitor log at data centres.", "Administration", "Access System", "PS-1 Premises"),
    ("CCTV retention 30 days", "CCTV footage retained for 30 days.", "Administration", "CCTV", "PS-1 Premises"),
    ("Encryption in transit", "TLS enforced for customer data in transit.", "IT Security", "Gateway", "EN-1 Encryption"),
    ("Encryption at rest for confidential data", "Databases holding Confidential data encrypted at rest.", "IT Security", "Databases", "EN-1 Encryption"),
]


def seed(reset: bool = False) -> None:
    init_db()
    pol_dir = config.DATA_DIR / "policies"
    pol_dir.mkdir(exist_ok=True)
    with SessionLocal() as db:
        # Only the shared sample register (owner_id NULL) is seeded or reset; users' own registers are never touched.
        if db.query(Policy).filter(Policy.owner_id.is_(None)).count():
            if not reset:
                print("Already seeded. Use --reset to replace policies/controls (clears mappings and actions).")
                return
            counts = {"actions": db.query(Action).delete(), "mappings": db.query(Mapping).delete(),
                      "controls": db.query(Control).filter(Control.owner_id.is_(None)).delete(),
                      "policies": db.query(Policy).filter(Policy.owner_id.is_(None)).delete()}
            audit.write(db, "system", "seed", 0, "reset_register", counts, {"policies": len(POLICIES), "controls": len(CONTROLS)})
        by_section: dict[str, Policy] = {}
        for title, section, text in POLICIES:
            p = Policy(title=title, section=section, text=text)
            db.add(p)
            by_section[section] = p
        db.flush()
        for name, desc, owner, system, section in CONTROLS:
            db.add(Control(name=name, description=desc, owner=owner, system=system,
                           policy_id=by_section[section].id))
        db.commit()

    for old in pol_dir.glob("*.md"):
        old.unlink()
    for title in dict.fromkeys(t for t, _, _ in POLICIES):
        body = "\n\n".join(f"## {s}\n{x}" for t, s, x in POLICIES if t == title)
        (pol_dir / f"{title.replace(' ', '_').replace('&', 'and')}.md").write_text(
            f"# {title}\n\n{body}\n", encoding="utf-8")
    pd.DataFrame(CONTROLS, columns=["name", "description", "owner", "system", "policy_section"]) \
        .to_excel(config.DATA_DIR / "control_register.xlsx", index=False)
    print(f"Seeded {len(POLICIES)} policy sections and {len(CONTROLS)} controls.")


if __name__ == "__main__":
    seed(reset="--reset" in sys.argv)
