# Design System — Money Transfer Management System

## 1. Visual Identity & Core Rules
- **Personality:** Calm, trustworthy, precision-engineered Egyptian fintech.
- **Strict Solid-Color Policy:** **ZERO gradients anywhere.** No gradient backgrounds, no gradient buttons, no gradient cards, no gradient decorations. All depth comes from crisp tonal surface layering, subtle 1px borders, clear typography hierarchy, and restrained elevation.
- **Icons:** `lucide-react-native` exclusively. Consistent stroke weight (`1.8`–`2.0`), zero emojis used as UI icons.

---

## 2. Color Tokens

### Brand & Semantic (Solid Only)
| Token | Hex | Usage |
|---|---|---|
| `primary` | `#16865B` | Primary actions, active tab, main commission card, key highlights |
| `primaryDark` | `#0F6B49` | Pressed state, secondary green accents, high-contrast brand labels |
| `primarySoftLight` | `#E6F4EE` | Subtle icon wells, active pill background (Light mode) |
| `primarySoftDark` | `#173428` | Subtle icon wells, active pill background (Dark mode) |
| `success` | `#16A36A` | Received Cash, Deposit incoming, positive status |
| `warning` | `#E5A23B` | Pending / Not Received Cash, open-session alerts |
| `danger` | `#D94B4B` | Cancelled, Outgoing alerts, destructive actions, errors |
| `info` | `#2B6CB0` | Neutral informational badges (e.g., InstaPay accent) |

### Light Theme Neutrals
| Token | Hex | Usage |
|---|---|---|
| `background` | `#F5F8F6` | App screen background |
| `surface` | `#FFFFFF` | Cards, sheets, tab bar, inputs |
| `surfaceElevated` | `#F0F4F2` | Secondary inset wells, segmented controls |
| `border` | `#DDE5E0` | Subtle 1px card & divider lines |
| `textPrimary` | `#111A15` | Headings, financial amounts |
| `textSecondary` | `#4E5E55` | Subtitles, metadata, labels |
| `textMuted` | `#7A8A81` | Placeholders, disabled labels |

### Dark Theme Neutrals
| Token | Hex | Usage |
|---|---|---|
| `background` | `#101713` | App screen background |
| `surface` | `#1B2520` | Cards, sheets, tab bar, inputs |
| `surfaceElevated` | `#233029` | Secondary inset wells, segmented controls |
| `border` | `#2C3B33` | Subtle 1px card & divider lines |
| `textPrimary` | `#F1F6F3` | Headings, financial amounts |
| `textSecondary` | `#A9B8AF` | Subtitles, metadata, labels |
| `textMuted` | `#73847A` | Placeholders, disabled labels |

---

## 3. Typography
- **English (LTR):** `Inter` (Regular 400, Medium 500, SemiBold 600, Bold 700)
- **Arabic (RTL):** `IBMPlexSansArabic` (Regular 400, Medium 500, SemiBold 600, Bold 700)
- **Financial Numbers:** Tabular numerals (`fontVariant: ['tabular-nums']`) for clean alignment in lists, reports, and balance summaries.

| Scale | Size | Line Height | Weight | Usage |
|---|---|---|---|---|
| `heroAmount` | 32px | 40px | Bold | Daily Net Commission on Home |
| `titleLarge` | 24px | 32px | Bold | Screen headings |
| `titleMedium` | 18px | 26px | SemiBold | Section headers, modal titles |
| `bodyLarge` | 16px | 24px | Medium | Key row labels, primary buttons |
| `body` | 14px | 20px | Regular | Default body text, inputs |
| `caption` | 12px | 16px | Medium | Badges, timestamps, metadata |
| `micro` | 11px | 14px | SemiBold | Tab labels, uppercase section tags |

---

## 4. Spacing, Radii & Elevation
- **Spacing Grid (4px base):** `xs: 4`, `sm: 8`, `md: 12`, `lg: 16`, `xl: 20`, `2xl: 24`, `3xl: 32`
- **Radii:** `sm: 8`, `md: 12`, `lg: 16`, `xl: 20`, `full: 999`
- **Borders:** 1px crisp borders preferred over heavy shadows (especially in Dark Mode).
- **Touch Targets:** Minimum `44×44` px for all interactive controls.

---

## 5. Localization & RTL Conventions
- Arabic (`ar`) = full RTL layout (`direction: 'rtl'`, aligned right, back arrow flips to right, drawer/wallet cards align right-to-left).
- English (`en`) = full LTR layout (`direction: 'ltr'`, aligned left).
- Home Financial Overview mirrors automatically:
  - In Arabic RTL: Cash in Drawer on the right, Total Wallet Balances on the left.
  - In English LTR: Cash in Drawer on the left, Total Wallet Balances on the right.

---

## 6. Motion & Micro-Interactions
Powered by `react-native-reanimated`:
- Subtle spring press feedback on buttons & quick action tiles (`scale: 0.97`).
- Smooth fade/slide card entrances (`FadeInDown` with restrained 30–60ms stagger).
- Animated financial balance transitions on updates.
- Smooth bottom modal / confirmation transitions.
- Skeleton loading shimmer (solid tonal pulse, no rainbow gradients).
