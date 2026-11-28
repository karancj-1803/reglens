# CLAUDE.md — AI Regulatory Change & Compliance Copilot

## 1. Aesthetic Thesis (Non-Negotiable)
- **Visual Direction:** Quiet, high-precision regulatory instrument combining Linear's crisp command restraint, Vercel's sharp technical clarity, and Apple's calm typographic hierarchy and spatial breathing room.
- **Reference Mood:** Linear issue triage & keyboard-first clarity, Vercel documentation & deployment surfaces, Apple HIG calm contrast and restrained chrome.
- **Signature Detail:** Split-pane citation verification—every finding pairs structured obligation/control/gap metadata on the left with the cited circular page and highlighted source quote on the right, separated by crisp `1px` rules and `tabular-nums` alignment for clauses, pages, confidence scores, and dates.
- **Core Rule:** Compliance officers and auditors need calm, high-trust verification—not flashy SaaS cards or marketing fluff. If replacing the brand name leaves a generic AI wrapper, the layout has failed.

## 2. Locked Design Tokens
*(Do not introduce ad-hoc colors, fonts, or radii outside this system)*
- **Display & Body Font:** `Plus Jakarta Sans` or `Geist` (load cleanly via Google Fonts / local asset; never fall back to Inter, Roboto, or Arial)
- **Mono Font:** `JetBrains Mono` or `Geist Mono` (mandatory `tabular-nums` for clause IDs, page numbers, confidence scores, deadlines, severity counts, and audit timestamps)
- **Color Palette (90 / 8 / 2 Ratio):**
  - Primary Canvas: `#FAFAFA` (crisp light surface for calm reading)
  - Elevated Surface: `#FFFFFF` (active panes, inspection cards, modal surfaces)
  - Hairline Border: `#E4E4E7` (and `#D4D4D8` for crisp dividers)
  - Primary Ink: `#09090B`
  - Muted Ink: `#52525B`
  - Single Brand Accent: `#18181B` or `#0066FF` (reserved strictly for primary actions, active tabs, and focus indicators; semantic status indicators for Covered / Partial / Gap and High / Medium / Low severity remain subtle, high-contrast, and restrained)
- **Dark Mode (`<html data-theme="dark">`, same 90 / 8 / 2 ratio, same rules):**
  - Primary Canvas: `#09090B`; Elevated Surface: `#131316`
  - Hairline Border: `#27272A` (and `#3F3F46` for crisp dividers)
  - Primary Ink: `#FAFAFA`; Muted Ink: `#A1A1AA`
  - Single Brand Accent: `#3385FF` (hover `#5C9DFF`), with `#09090B` text on accent fills for contrast; status inks lighten to `#4ADE80` Covered, `#FBBF24` Partial, `#F87171` Gap on faint dark washes
  - Overlay shadow: `0 8px 24px -4px rgba(0, 0, 0, 0.5)`; every other rule (flat hairlines, radii, no gradients or glass) is unchanged
- **Corner Radius:** `6px` for buttons, inputs, and panels; `4px` for compact metadata tags; `9999px` only for small status/confidence dots if needed.
- **Elevation:** Flat `1px` hairline borders by default; drop shadows forbidden except subtle popover/modal overlays (`0 8px 24px -4px rgba(9, 9, 11, 0.08)`).

## 3. Hard Anti-Slop Bans
- **NO** purple/indigo/blue-to-cyan gradients, glowing blobs, or glassmorphism blur cards.
- **NO** uniform 3- or 4-column KPI stat-card rows with heavy drop shadows or decorative icons in every header.
- **NO** card-inside-card nesting or boxed wrappers around every paragraph or table cell.
- **NO** emoji icons in UI labels, status pills, or headings.
- **NO** marketing hero banners, buzzword copy ("Unlock insights", "Supercharge compliance", "Next-gen AI"), or fake multi-tenant SaaS chrome.

## 4. Product Scope, Screens & Guardrails
- **Canonical Hero Screen (`src/pages/Review.tsx`):** Build and refine the Review screen first. Left pane shows the obligation, clause ID, page, verbatim quote, confidence score (flagging `< 0.6` clearly), mapped policy/control, coverage (`Covered` / `Partial` / `Gap`), severity (`High` / `Medium` / `Low`), and drafted action/policy redline. Right pane shows the source PDF page with the quoted clause highlighted. Primary actions: **Approve**, **Edit**, **Reject**.
- **Secondary Screens:** `Dashboard.tsx`, `Circulars.tsx`, `AuditLog.tsx` (matching the same calm typography, hairline borders, and data density).
- **Compliance & AI Truthfulness:** Always surface `"AI-proposed · Pending review"` until a finding is approved or edited. Never hide low-confidence quotes or fabricate citations. Respect non-goals: local demo focus, role switcher rather than complex auth, no external GRC/ticketing integration required.
- **12-Hour Hackathon Discipline:** Keep FR1–FR8 working end-to-end at every step. Cache LLM responses and keep UI clean, fast, and reliable offline.

## 5. Engineering & Skill Execution Rules
- **Logic Preservation:** Do NOT alter FastAPI endpoints, Pydantic schemas, SQLite models, confidence calculation logic, or audit log `before_json` / `after_json` behavior while restructuring UI.
- **Single-Skill Authority:** Use `/frontend-design` (or `/impeccable`) as the sole visual decision-maker during a UI pass; use ECC (`everything-claude-code`) for structured planning and verification without blending conflicting design rules.
- **Playwright Verification Loop (Mandatory Before Finishing):**
  1. Start backend and frontend dev servers and open the target route in Playwright at `1440x900` and `390x844`.
  2. Verify zero console/page errors, working Approve / Edit / Reject / filter controls, and zero horizontal overflow.
  3. Inspect screenshots critically against Sections 1–3 and fix any generic or cramped patterns before finishing.