const sharp = require('sharp');
const pngToIco = require('png-to-ico').default || require('png-to-ico');
const fs = require('fs');
const path = require('path');

const inputPath = path.join(__dirname, '../assets/icon.png');
const tempPath = path.join(__dirname, '../assets/icon-temp.png');
const outputPath = path.join(__dirname, '../assets/icon.ico');

async function convert() {
  try {
    // First convert to proper PNG with sharp (256x256)
    await sharp(inputPath)
      .resize(256, 256)
      .png()
      .toFile(tempPath);
    console.log('Resized to 256x256 PNG');
    
    // Then convert to ICO
    const buf = await pngToIco(tempPath);
    fs.writeFileSync(outputPath, buf);
    console.log('Created icon.ico');
    
    // Clean up temp file
    fs.unlinkSync(tempPath);
  } catch (err) {
    console.error(err);
  }
}

convert();
