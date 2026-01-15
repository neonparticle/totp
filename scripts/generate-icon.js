const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const sizes = [16, 32, 48, 64, 128, 256];
const svgPath = path.join(__dirname, '../assets/icon.svg');
const outputDir = path.join(__dirname, '../assets');

async function generateIcons() {
  const svgBuffer = fs.readFileSync(svgPath);
  
  // Generate PNGs for each size
  for (const size of sizes) {
    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(path.join(outputDir, `icon-${size}.png`));
    console.log(`Generated icon-${size}.png`);
  }
  
  // Generate main 256x256 PNG (electron-builder can use this)
  await sharp(svgBuffer)
    .resize(256, 256)
    .png()
    .toFile(path.join(outputDir, 'icon.png'));
  console.log('Generated icon.png');
}

generateIcons().catch(console.error);
