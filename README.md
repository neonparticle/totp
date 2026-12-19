# TOTP Authenticator

A beautiful, modern Windows desktop TOTP (Time-based One-Time Password) authenticator app built with Electron and TypeScript.

![TOTP Authenticator](https://img.shields.io/badge/Platform-Windows-blue) ![Electron](https://img.shields.io/badge/Electron-28.0-47848F) ![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6)

## Features

- 🔐 **Secure Storage** - Secrets are encrypted locally with a key held by your operating system
- ⏱️ **Real-time Codes** - TOTP codes refresh every 30 seconds with visual countdown
- 📋 **One-click Copy** - Click any code to copy it to your clipboard
- 🎨 **Forge Theme** - The same iron and ember look as DataScope and Art Director
- 📱 **QR Code Import** - Import accounts from QR code images
- 💾 **Encrypted Backups** - Export everything to a password-protected file and import it on another computer
- 🔄 **Automatic Updates** - The Windows installer build updates itself from GitHub Releases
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

1. Click **Add account** at the bottom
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

### Moving to Another Computer

1. Click the settings button at the bottom right and choose **Export backup**
2. Pick a backup password and save the `.totpbackup` file
3. On the other computer, choose **Import backup**, select the file and enter the password

Accounts that already exist on the other computer are skipped. The backup password can't be recovered.

### Updates

| Build | What happens when there is a new version |
| --- | --- |
| Windows installer (`Setup`) | Downloads in the background, then installs on restart or quit |
| Windows portable, macOS | Shows a banner that links to the download page |

## Releasing

Every push to `main` runs the release workflow. It publishes a release only if the version in `package.json` doesn't have one yet, so to ship a new version:

```bash
npm version minor   # or patch / major
git push
```

## Security

- Secrets and saved passwords are encrypted with a key that the operating system ties to your user account (DPAPI on Windows, Keychain on macOS). This starts on the second launch, once the app has confirmed the key was saved
- Copying the app's data folder to another computer doesn't work, and reinstalling the operating system makes the data unreadable, so keep an exported backup
- Backup files are encrypted with your password (scrypt and AES-256-GCM)
- Your accounts are never sent anywhere. The app goes online only to check GitHub for updates
- Codes work completely offline

## Tech Stack

- **Electron** - Cross-platform desktop framework
- **TypeScript** - Type-safe JavaScript
- **otplib** - TOTP generation library
- **electron-store** - Local storage

## Project Structure

```
totp/
├── src/
│   ├── main.ts          # Main Electron process
│   ├── accounts.ts      # Encrypted account storage
│   ├── backup.ts        # Encrypted backup format
│   ├── updater.ts       # Update checks
│   ├── preload.ts       # Preload script for IPC
│   └── renderer/
│       ├── index.html   # UI and renderer logic
│       ├── styles.css   # Forge theme
│       └── fonts/       # Bundled fonts
├── package.json
├── tsconfig.json
└── README.md
```

## License

MIT License
