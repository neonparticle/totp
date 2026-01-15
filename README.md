# TOTP Authenticator

A beautiful, modern Windows desktop TOTP (Time-based One-Time Password) authenticator app built with Electron and TypeScript.

![TOTP Authenticator](https://img.shields.io/badge/Platform-Windows-blue) ![Electron](https://img.shields.io/badge/Electron-28.0-47848F) ![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6)

## Features

- 🔐 **Secure Storage** - Secrets are encrypted locally using electron-store
- ⏱️ **Real-time Codes** - TOTP codes refresh every 30 seconds with visual countdown
- 📋 **One-click Copy** - Click any code to copy it to your clipboard
- 🎨 **Beautiful UI** - Modern, dark-themed interface with smooth animations
- 📱 **QR Code Import** - Import accounts from QR code images
- 🖥️ **Native Experience** - Custom frameless window with native controls

## Installation

### Prerequisites

- Node.js 18+ 
- npm or yarn

### Setup

1. Clone or download this repository

2. Install dependencies:
```bash
npm install
```

3. Run the app in development mode:
```bash
npm run dev
```

4. Build for production:
```bash
npm run package
```

## Usage

### Adding an Account

1. Click the **+** button in the top right
2. Enter the service name (e.g., "Google", "GitHub")
3. Enter your account name/email
4. Enter the secret key provided by the service
5. Click **Add Account**

### Copying Codes

- Click on any TOTP code to copy it to your clipboard
- A confirmation toast will appear

### Deleting an Account

- Hover over an account card
- Click the trash icon that appears
- Confirm the deletion

## Security

- All secrets are stored locally in an encrypted file
- No data is sent to any external servers
- The app works completely offline

## Tech Stack

- **Electron** - Cross-platform desktop framework
- **TypeScript** - Type-safe JavaScript
- **otplib** - TOTP generation library
- **electron-store** - Encrypted local storage

## Project Structure

```
totp/
├── src/
│   ├── main.ts          # Main Electron process
│   ├── preload.ts       # Preload script for IPC
│   └── renderer/
│       └── index.html   # UI and renderer logic
├── package.json
├── tsconfig.json
└── README.md
```

## License

MIT License
