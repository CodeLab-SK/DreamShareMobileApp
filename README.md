# DreamShare mobile app

Install dependencies with `npm install`, then run `npx expo start`. On first launch, enter the deployed backend origin (for example `https://your-api.vercel.app`) in Server Connection and tap Connect. Use that same address for web and mobile. The app supports selecting multiple files for local or code sharing, removes global shares, polls the shared board while it is open, and scans each file's QR code to download it directly. Downloads are saved to app storage and opened in the native share sheet.
