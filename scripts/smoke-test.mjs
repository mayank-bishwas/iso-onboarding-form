import { chromium } from 'playwright';

const BASE_URL = 'http://localhost:3001';
const API_URL = 'http://localhost:3010';

const TEST_DATA = {
  fullName: 'Aarav Kumar',
  email: 'aarav.kumar@mithilaharvest.in',
  personalEmail: 'aarav.kumar@gmail.com',
  personalPhone: '+91 98765 43210',
  businessName: 'Mithila Harvest & Gifts',
  businessAbout: 'We sell handcrafted Madhubani paintings, organic spices, and traditional gifts from Darbhanga, Bihar.',
  businessLocation: 'Darbhanga, Bihar, India',
  serviceAreas: 'Darbhanga, Madhubani, Samastipur, Muzaffarpur, Patna',
  businessHours: 'Mon-Sat 10am-8pm, Sun closed',
  businessPhone: '+91 6272 123456',
  businessEmail: 'hello@mithilaharvest.in',
  businessWhatsApp: '+91 98765 43210',
  otherContact: 'Instagram DM',
  website: 'https://mithilaharvest.in',
  socialMedia: 'Instagram: https://instagram.com/mithilaharvest\nFacebook: https://facebook.com/mithilaharvest',
  marketplaces: 'Amazon: https://amazon.in/mithilaharvest\nFlipkart: https://flipkart.com/mithilaharvest',
  story: 'My father’s grocery store showed me how hard it is for small businesses to keep pace as customers move online. So with iSellOnline—we aim to make MSMEs digital growth simple, fast, and affordable.',
  colourPreference: 'Saffron-Green',
  favouriteBrands: 'Amul, FabIndia, Khadi',
  referenceWebsite: 'https://example.com/reference',
  acknowledgementAccepted: true
};

const PRODUCTS_SERVICES = [
  { type: 'product', desc: 'Madhubani Painting - Traditional folk art from Mithila region, hand-painted on cotton canvas, A3 size, INR 2,500.' },
  { type: 'product', desc: 'Organic Turmeric Powder - Home-grown turmeric from our farm in Darbhanga, 200g packet, INR 180.' },
  { type: 'product', desc: 'Handwoven Sikki Grass Basket - Traditional Mithila craft, medium size, INR 650.' },
  { type: 'service', desc: 'Custom Madhubani Wall Art - Personalized wall paintings for homes and offices, INR 5,000+.' },
  { type: 'product', desc: 'Organic Rice - Sona Masoori rice grown without pesticides, 1kg pack, INR 120.' },
  { type: 'product', desc: 'Traditional Gifts Box - Assorted Mithila handicrafts and sweets for festivals, INR 800.' },
  { type: 'service', desc: 'Madhubani Painting Workshop - Learn traditional Mithila art techniques, 3-hour session, INR 1,500.' },
  { type: 'product', desc: 'Organic Honey - Raw honey from local beekeepers, 500g jar, INR 350.' },
  { type: 'product', desc: 'Handmade Paper Products - Eco-friendly notebooks and cards made from recycled paper, INR 200.' }
];

const LICENCES = [
  { desc: 'GST Registration - GSTIN: 10ABCDE1234F1Z5, valid for Darbhanga, Bihar.' },
  { desc: 'FSSAI License - Food safety license for organic spices and honey, License No: 10021052000123.' },
  { desc: 'Trade License - Municipal trade license from Darbhanga Municipal Corporation, valid until March 2027.' },
  { desc: 'MSME Udyam Registration - Udyam Registration Number: UDYAM-BR-12-0001234.' },
  { desc: 'Shop and Establishment Act Registration - Bihar state registration, valid for retail shop.' },
  { desc: 'Professional Tax Registration - Bihar professional tax enrollment, PTR No: BR-PT-2024-00567.' },
  { desc: 'EPF Registration - Employees Provident Fund registration for staff, Code: BR/DAR/00123.' },
  { desc: 'ESI Registration - Employees State Insurance registration, Code: BR/DAR/ESI/00456.' },
  { desc: 'Trademark Registration - Mithila Harvest & Gifts brand trademark, Application No: 5678901.' }
];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  console.log('Opening form at', BASE_URL);
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });

  // Wait for form to load
  await page.waitForSelector('#email', { state: 'visible' });

  // Fill Section 1 - Email
  await page.fill('#email', TEST_DATA.email);

  // Section 2 - About You (all fields in same section)
  await page.click('#nextBtn'); // reveals section 2
  await page.waitForSelector('#fullName', { state: 'visible' });
  await page.fill('#fullName', TEST_DATA.fullName);
  await page.fill('#personalEmail', TEST_DATA.personalEmail);
  await page.fill('#personalPhone', TEST_DATA.personalPhone);

  // Section 3 - About Your Business
  await page.click('#nextBtn');
  await page.waitForSelector('#businessName', { state: 'visible' });
  await page.fill('#businessName', TEST_DATA.businessName);
  await page.fill('#businessAbout', TEST_DATA.businessAbout);
  await page.fill('#businessLocation', TEST_DATA.businessLocation);
  await page.fill('#serviceAreas', TEST_DATA.serviceAreas);
  await page.fill('#businessHours', TEST_DATA.businessHours);
  await page.fill('#businessPhone', TEST_DATA.businessPhone);
  await page.fill('#businessEmail', TEST_DATA.businessEmail);
  await page.fill('#businessWhatsApp', TEST_DATA.businessWhatsApp);
  await page.fill('#otherContact', TEST_DATA.otherContact);

  // Section 4 - Existing Online Presence
  await page.click('#nextBtn');
  await page.waitForSelector('#website', { state: 'visible' });
  await page.fill('#website', TEST_DATA.website);
  await page.fill('#socialMedia', TEST_DATA.socialMedia);
  await page.fill('#marketplaces', TEST_DATA.marketplaces);

  // Section 5 - Products and/or Services
  await page.click('#nextBtn');
  await page.waitForSelector('#ps_desc_0', { state: 'visible' });
  // Add 9 product/service entries (3 are pre-added, need 6 more)
  for (let i = 3; i < 9; i++) {
    await page.click('#addProductService');
    await page.waitForTimeout(100);
  }

  for (let i = 0; i < 9; i++) {
    const ps = PRODUCTS_SERVICES[i];
    await page.check(`input[name="ps_type_${i}"][value="${ps.type}"]`);
    await page.fill(`#ps_desc_${i}`, ps.desc);
  }

  // Section 6 - Licences and Certifications
  await page.click('#nextBtn');
  await page.waitForSelector('#lic_desc_0', { state: 'visible' });
  // Add 9 licence entries (1 is pre-added, need 8 more)
  for (let i = 1; i < 9; i++) {
    await page.click('#addLicence');
    await page.waitForTimeout(100);
  }

  for (let i = 0; i < 9; i++) {
    await page.fill(`#lic_desc_${i}`, LICENCES[i].desc);
  }

  // Section 7 - Something Extra
  await page.click('#nextBtn');
  await page.waitForSelector('#story', { state: 'visible' });
  await page.fill('#story', TEST_DATA.story);
  await page.fill('#colourPreference', TEST_DATA.colourPreference);
  await page.fill('#favouriteBrands', TEST_DATA.favouriteBrands);
  await page.fill('#referenceWebsite', TEST_DATA.referenceWebsite);

  // Upload files - ownerPhotos (2 slots, image)
  await page.setInputFiles('input[name="ownerPhotos"]', 'placeholder.png');

  // Upload files - businessPhotos (4 slots, image)
  await page.setInputFiles('input[name="businessPhotos"]', 'placeholder.png');

  // Upload files - extraPhotos (4 slots, document - accepts pdf too)
  // Create a simple text file as document
  await page.setInputFiles('input[name="extraPhotos"]', 'placeholder.png');

  // Upload files for product/service images (ps_images_0 through ps_images_8, 2 slots each, image)
  for (let i = 0; i < 9; i++) {
    await page.setInputFiles(`input[name="ps_images_${i}"]`, 'placeholder.png');
  }

  // Upload files for licence attachments (lic_attachment_0 through lic_attachment_8, 2 slots each, document)
  for (let i = 0; i < 9; i++) {
    await page.setInputFiles(`input[name="lic_attachment_${i}"]`, 'placeholder.png');
  }

  // Section 8 - Review and Submit
  await page.click('#nextBtn');
  await page.waitForSelector('#submissionAcknowledgement', { state: 'visible' });

  // Check acknowledgement
  await page.check('input[name="submissionAcknowledgement"]');

  // Submit
  console.log('Submitting form...');
  await page.click('#submitBtn');

  // Wait for success or error
  await page.waitForTimeout(3000);

  // Check for success modal
  const successVisible = await page.isVisible('.submission-icon.success');
  const errorVisible = await page.isVisible('.submission-icon.error');

  if (successVisible) {
    console.log('SUCCESS: Form submitted successfully!');
    const submissionId = await page.textContent('p strong');
    console.log('Submission details:', submissionId);
  } else if (errorVisible) {
    const errorMsg = await page.textContent('.submission-icon.error + p, .submission-details p');
    console.log('ERROR: Form submission failed:', errorMsg);
  } else {
    console.log('UNKNOWN: No success or error modal visible');
  }

  await browser.close();
}

main().catch(console.error);
