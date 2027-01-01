import React, { useMemo, useState } from 'react';
import FlowText from './FlowText.jsx';
import { BookOpen, Copy, Search, CheckCircle2, AlertTriangle, ShieldAlert, ArrowRight } from 'lucide-react';

const GUIDE_SECTIONS = [
  {
    id: 'start',
    badge: '01',
    enTitle: 'Quick Start & Golden Rules',
    hiTitle: 'शुरुआत और ज़रूरी नियम',
    enSummary: 'How SSM Infratech Factory ERP works end-to-end in 5 simple steps.',
    hiSummary: 'पूरी फैक्ट्री का काम सिर्फ़ 5 आसान स्टेप में कैसे चलता है।',
    tone: 'emerald',
    steps: [
      {
        en: '1. Purchase Raw Material: Go to Purchase & Raw → create a PO (order) or use Direct Purchase when goods arrive immediately. Stock increases ONLY when goods are received.',
        hi: '1. कच्चा माल खरीदें: Purchase & Raw में जाएँ → पहले PO (ऑर्डर) बनाएँ, या माल सीधे आ जाए तो Direct Purchase भरें। स्टॉक सिर्फ़ Receive करने पर ही बढ़ता है।',
        tags: ['Purchase & Raw', 'Create PO', 'Receive', 'Direct Purchase'],
        req: true,
      },
      {
        en: '2. Dry / Sort (Own Staff — Optional): Use Contractors → 1. Drying / Sorting only when your own workers dry wet lots. If the contractor dries it themselves, skip straight to 2. Contractors → Give Raw.',
        hi: '2. सुखाना / छँटाई (खुद का स्टाफ़ — वैकल्पिक): जब अपने मज़दूर माल सुखाएँ तभी Contractors → 1. Drying / Sorting भरें। अगर ठेकेदार खुद सुखाता है तो सीधे 2. Contractors → Give Raw पर जाएँ।',
        tags: ['Contractors', '1. Drying / Sorting', 'Record Drying'],
      },
      {
        en: '3. Give Raw Material & Receive Ready Goods: In Contractors → 2. Contractors, issue raw material to a contractor. When work finishes, go to 3. Receive Ready and enter accepted, rejected, unused returned material, and waste.',
        hi: '3. ठेकेदार को माल देना और तैयार माल लेना: Contractors → 2. Contractors से ठेकेदार को कच्चा माल दें। काम पूरा होने पर 3. Receive Ready में सही पीस, रिजेक्ट पीस, बचा लौटा माल और वेस्ट भरें।',
        tags: ['2. Contractors', '3. Receive Ready', '4. Hisab & Pay'],
        req: true,
      },
      {
        en: '4. Approve QC & Settle Hisab: In 4. Hisab & Pay, check material used vs ready output and contractor rate. Godown Stock and contractor payable update ONLY after you click Approve.',
        hi: '4. चेक करके मंज़ूरी (Approve) और हिसाब: 4. Hisab & Pay में दिया माल vs बना माल और रेट मिलाएँ। Godown Stock और ठेकेदार की मज़दूरी सिर्फ़ Approve करने के बाद ही जुड़ती है।',
        tags: ['4. Hisab & Pay', 'Approve', 'Pay Contractor'],
        req: true,
      },
      {
        en: '5. Sell & Collect Payment: In Sales & Bills, make one bill per sale (+ New Bill), dispatch against that bill (Delivery Slip), and collect dues inside Party Due (Khata) or against the bill.',
        hi: '5. बिक्री और वसूली: Sales & Bills में हर बिक्री का सिर्फ़ एक बिल (+ New Bill) बनाएँ, भेजने की पर्ची (Delivery Slip) उसी बिल से बनाएँ और वसूली Party Due (Khata) में दर्ज करें।',
        tags: ['Sales & Bills', '+ New Bill', 'Party Due', 'Delivery Slip'],
        req: true,
      },
    ],
    rules: [
      {
        en: 'Role Access: Operator handles ALL daily entries (Purchase, Drying, Contractors, Godown Stock, Sales, Delivery, Expenses, Staff Haziri/Salary, Daily & Weekly). Owner ONLY controls Profit & Advice, Settings, Themes, Company/GST, Staff Accounts, and Backups.',
        hi: 'कौन क्या देख सकता है: Operator रोज़ की सभी एंट्री (खरीद, सुखाना, ठेकेदार, स्टॉक, बिक्री, डिलीवरी, खर्च, हाज़िरी/सैलरी, Daily & Weekly) करता है। Profit & Advice, Settings, Themes, GST, स्टाफ़ लॉगिन और Backup सिर्फ़ Owner के पास लॉक हैं।',
      },
      {
        en: 'Popups & Notifications: Every entry opens cleanly in a popup modal — finish and click Save before closing. Success/error messages always appear at the TOP CENTER of the screen.',
        hi: 'पॉपअप और मैसेज: हर एंट्री पॉपअप (Modal) में खुलती है — सेव बटन दबाकर ही बंद करें। सही या गलती का मैसेज हमेशा स्क्रीन के ऊपर बीच (Top Center) में दिखेगा।',
      },
      {
        en: 'Strict 2-Seat Security: There is NO public signup. Only 1 Owner and 1 Operator account exist. Never share your login password with anyone. Forgot password? Ask the Owner for a Reset Code from Settings → Staff & Access.',
        hi: 'सुरक्षा नियम: पब्लिक साइनअप बंद है। पूरे ऐप में सिर्फ़ 1 Owner और 1 Operator का लॉगिन है। अपना पासवर्ड किसी को न दें। पासवर्ड भूल जाएँ तो Owner से Settings → Staff & Access से Reset Code माँगें।',
      },
    ],
  },
  {
    id: 'home',
    badge: '02',
    enTitle: 'Home (Dashboard) & Navigation',
    hiTitle: 'होम स्क्रीन और मेनू',
    enSummary: 'Fast overview of daily factory work and sidebar controls.',
    hiSummary: 'रोज़ के काम का त्वरित नज़ारा और साइडबार बटन।',
    tone: 'amber',
    steps: [
      {
        en: 'Sidebar Menu (Left / Mobile "Menu" button): Jump between Home, Purchase & Raw, Contractors, Godown Stock, Sales & Bills, Accounts & Staff, and Daily & Weekly (Operator) or Profit & Advice + Settings (Owner).',
        hi: 'साइडबार मेनू (बाएँ तरफ / मोबाइल में Menu बटन): Home, Purchase & Raw, Contractors, Godown Stock, Sales & Bills, Accounts & Staff और Daily & Weekly (Operator) या Profit & Advice + Settings (Owner) पर सीधे जाएँ।',
        tags: ['Home', 'Menu', 'Sidebar'],
      },
      {
        en: 'Recent Sales Bills & Recent Contractor Jobs: Quick snapshot tables on Home. Operator sees sheet counts and job statuses (no factory profit, cost, or Owner analytics).',
        hi: 'ताज़ा बिक्री बिल और ठेकेदार के काम: होम पर दोनों टेबल दिखती हैं। Operator को पीस और काम की स्थिति दिखती है (फैक्ट्री का प्रॉफ़िट, लागत या Owner रिपोर्ट नहीं दिखती)।',
        tags: ['Recent Sales Bills', 'Recent Contractor Jobs'],
      },
      {
        en: 'Sidebar Footer: Shows your name + role badge (OPERATOR / OWNER), "Log" button (Operator activity log), and "Sign Out" button. Always Sign Out on shared PCs.',
        hi: 'साइडबार के नीचे: आपका नाम और रोल (OPERATOR / OWNER), "Log" बटन और "Sign Out" बटन होता है। शेयर किए हुए कंप्यूटर पर काम खत्म करके Sign Out ज़रूर करें।',
        tags: ['Log', 'Sign Out'],
      },
      {
        en: 'Live Factory Portal Badge: Shows "Synced" with a green dot when connected to the cloud database. If a yellow banner says "New entries are available", finish your current form first and then click Refresh records.',
        hi: 'Live Factory Portal: हरे डॉट के साथ "Synced" का मतलब आपका डेटा सुरक्षित रूप से ऑनलाइन सेव है। अगर पीला बैनर दिखे "New entries are available", तो पहले चल रहा फॉर्म सेव करें फिर Refresh records दबाएँ।',
        tags: ['Synced', 'Refresh records'],
      },
    ],
  },
  {
    id: 'purchase',
    badge: '03',
    enTitle: 'Purchase & Raw Material (PO → Receive → Stock)',
    hiTitle: 'खरीद और कच्चा माल (PO → Receive → Stock)',
    enSummary: 'Order raw material, receive deliveries with driver/vehicle info, and track PO vs Bill differences.',
    hiSummary: 'कच्चा माल ऑर्डर करें, गाड़ी/ड्राइवर की जानकारी के साथ रिसीव करें और PO vs Bill का फर्क पकड़ें।',
    tone: 'emerald',
    tabs: [
      { name: 'Purchase Orders', descEn: 'Create & track open POs. Click Receive when the truck arrives.', descHi: 'खुले PO देखें और बनाएँ। गाड़ी आने पर Receive दबाएँ।' },
      { name: 'Suppliers', descEn: 'Add suppliers, view pending payable balance, and click Pay Due.', descHi: 'सप्लायर जोड़ें, बकाया देखें और Pay Due से भुगतान दर्ज करें।' },
      { name: 'Raw Stock', descEn: 'Live stock quantities, custom units, avg rate, and low-stock alerts.', descHi: 'लाइव कच्चा माल स्टॉक, यूनिट, औसत रेट और कम स्टॉक अलर्ट।' },
      { name: 'Bills History', descEn: 'Every received bill with driver, vehicle, reject qty & PO diff.', descHi: 'सभी आए हुए बिल: ड्राइवर, गाड़ी नंबर, रिजेक्ट और PO फर्क।' },
    ],
    steps: [
      {
        en: 'Option A — Standard PO Flow: Click "Create PO" → choose Supplier, Material, Qty, Expected Rate, GST %. This is ONLY order booking — stock and payable do NOT change yet.',
        hi: 'तरीका A — पहले ऑर्डर (PO): "Create PO" दबाएँ → सप्लायर, माल, मात्रा, तय रेट और GST % भरें। यह सिर्फ़ ऑर्डर है — अभी स्टॉक या बकाया नहीं बदलेगा।',
        tags: ['Create PO', '+ New PO'],
        req: true,
      },
      {
        en: 'Receive Against PO (When truck arrives): Click "Receive" on the PO row → enter Actual Received Qty, Rejected Qty, Actual Bill Rate, GST %, Bill No, Vehicle No, and Brought By (Driver/Person name). Click "More Purchase Details" only if you have drying loss, freight, or extra notes.',
        hi: 'गाड़ी आने पर Receive करें: PO की लाइन पर "Receive" दबाएँ → असली प्राप्त मात्रा, रिजेक्ट मात्रा, बिल का असली रेट, GST %, बिल नंबर, गाड़ी नंबर और Brought By (लाने वाला/ड्राइवर) भरें। सुखाने का नुकसान, भाड़ा या नोट हो तो "More Purchase Details" खोलें।',
        tags: ['Receive', 'More Purchase Details', 'Brought By', 'Vehicle No'],
        req: true,
      },
      {
        en: 'PO vs Bill Difference (VERY IMPORTANT): If PO was for 100 pcs @ ₹50 but bill came for 95 pcs @ ₹52, ALWAYS enter the ACTUAL received qty (95) and ACTUAL bill rate (₹52). Stock and supplier account update with REAL goods received, and the difference automatically goes to Owner Profit & Advice radar!',
        hi: 'PO और बिल में फर्क हो तो (सबसे ज़रूरी नियम): अगर PO 100 पीस @ ₹50 का था लेकिन बिल 95 पीस @ ₹52 का आया, तो हमेशा असली आई हुई मात्रा (95) और असली बिल रेट (₹52) ही भरें। स्टॉक व सप्लायर खाता असली माल से ही अपडेट होगा और फर्क अपने आप Owner के Profit & Advice में चला जाएगा!',
        req: true,
      },
      {
        en: 'Option B — One-Step Direct Purchase: No PO made earlier? Click "Direct Purchase" (first button) → pick existing material/supplier OR add a brand-new Material Name + custom Unit (e.g. Ltr for Resin, KG, Sq.Ft, CFT / Ghan Foot, Sheets) and new Supplier in one popup!',
        hi: 'तरीका B — सीधी खरीद (Direct Purchase): पहले PO नहीं बना था? पहला बटन "Direct Purchase" दबाएँ → पुराना माल/सप्लायर चुनें, या एक ही फॉर्म में नया माल + कस्टम यूनिट (Ltr जैसे Resin, KG, Sq.Ft, CFT / घन फुट, Sheets) और नया सप्लायर तुरंत जोड़ दें!',
        tags: ['Direct Purchase', 'Additional Purchase Details'],
      },
      {
        en: 'Pay Supplier: Go to Suppliers tab → click "Pay Due" next to the supplier → enter Amount, Payment Mode (Cash/Bank/UPI), Date & Reference. Never enter the same payment twice.',
        hi: 'सप्लायर को भुगतान: Suppliers टैब में जाकर "Pay Due" दबाएँ → रकम, तरीका (Cash/Bank/UPI), तारीख और रेफ़रेंस भरें। एक ही भुगतान दोबारा न चढ़ाएँ।',
        tags: ['Suppliers', 'Pay Due'],
      },
    ],
    fields: [
      { field: 'Supplier, Material, Qty, Rate, Date', type: 'Required', noteEn: 'Needed for accurate stock & payable.', noteHi: 'सही स्टॉक और बकाया के लिए ज़रूरी।' },
      { field: 'Bill No, GST %, Paid Now', type: 'Required if billed', noteEn: 'Enter 0 if buying on full credit (udhar).', noteHi: 'पूरे उधार पर खरीद हो तो Paid Now में 0 भरें।' },
      { field: 'Vehicle No & Brought By (Driver)', type: 'Recommended', noteEn: 'Tracks who brought bad/rejected material.', noteHi: 'खराब/रिजेक्ट माल कौन सी गाड़ी से आया यह पकड़ने के लिए।' },
      { field: 'More Purchase Details (Drying loss / Freight / Notes)', type: 'Optional', noteEn: 'Open popup only when applicable.', noteHi: 'ज़रूरत हो तभी पॉपअप खोलकर भरें।' },
    ],
  },
  {
    id: 'contractor',
    badge: '04',
    enTitle: 'Contractors & Drying (Core Production Flow)',
    hiTitle: 'ठेकेदार और सुखाना (मुख्य कामकाज)',
    enSummary: 'Own staff drying, raw material issue to contractors, receiving ready/reject/waste goods, and net hisab settlement.',
    hiSummary: 'खुद के स्टाफ़ से सुखाना, ठेकेदार को कच्चा माल देना, तैयार/रिजेक्ट/वेस्ट माल लेना और पक्का हिसाब।',
    tone: 'orange',
    tabs: [
      { name: '1. Drying / Sorting', descEn: 'Optional: only when own workers dry wet lots before contractor issue.', descHi: 'वैकल्पिक: सिर्फ़ जब अपने मज़दूर गीला माल सुखाएँ।' },
      { name: '2. Contractors', descEn: 'Add contractors & click Give Raw to issue material.', descHi: 'ठेकेदार जोड़ें और Give Raw से कच्चा माल दें।' },
      { name: '3. Receive Ready', descEn: 'Receive ready sheets, rejects, unused returns & waste.', descHi: 'तैयार माल, रिजेक्ट, बचा लौटा माल और वेस्ट चढ़ाएँ।' },
      { name: '4. Hisab & Pay', descEn: 'Check material balance, Approve QC, and Pay Contractor.', descHi: 'माल का हिसाब मिलाएँ, Approve करें और भुगतान करें।' },
      { name: 'Rework & Ledger', descEn: 'Classify rejected sheets (Rework / Scrap / B-Grade).', descHi: 'रिजेक्ट पीस का फ़ैसला (दोबारा सही / स्क्रैप / B-ग्रेड)।' },
    ],
    steps: [
      {
        en: 'Step 1 — Record Drying / Sorting (Own Staff — Optional): Open "1. Drying / Sorting" only if your own staff dried the lot (enter Usable Dry Qty & Own Worker Hours). If the contractor dries raw material themselves, skip straight to "2. Contractors → Give Raw".',
        hi: 'स्टेप 1 — सुखाना / छँटाई (खुद का स्टाफ़ — वैकल्पिक): अपने मज़दूर माल सुखाएँ तभी "1. Drying / Sorting" भरें (सूखी मात्रा व अपने मज़दूरों के घंटे)। अगर ठेकेदार खुद सुखाता है तो इसे छोड़कर सीधे "2. Contractors → Give Raw" पर जाएँ।',
        tags: ['1. Drying / Sorting', 'Record Drying'],
      },
      {
        en: 'Step 2 — Add Contractor & Give Raw Material: In "2. Contractors", click "Add Contractor" if new (name, mobile, rate). To issue daily material, click "Give Raw" → pick Contractor, Output Product (SKU), Job Date, Expected Charge Rate, and Raw Material Qty. Godown raw stock deducts immediately.',
        hi: 'स्टेप 2 — ठेकेदार जोड़ें और कच्चा माल दें: नए ठेकेदार के लिए "Add Contractor" दबाएँ। रोज़ माल देने के लिए "Give Raw" → ठेकेदार, बनने वाला प्रोडक्ट (SKU), तारीख, तय रेट और कच्चे माल की मात्रा भरें। कच्चा माल स्टॉक तुरंत घट जाएगा।',
        tags: ['2. Contractors', 'Add Contractor', 'Give Raw'],
        req: true,
      },
      {
        en: 'Step 3 — Receive Ready Goods (Evening Hisab): In "3. Receive Ready", click "Receive" on the pending job → enter Accepted Good Qty, Rejected Qty, Actual Waste, and ANY Unused Raw Returned. Never mix unused returned raw with waste!',
        hi: 'स्टेप 3 — शाम को तैयार माल रिसीव करें: "3. Receive Ready" में काम के सामने "Receive" दबाएँ → सही बने पीस, रिजेक्ट पीस, वेस्ट और जो कच्चा माल बचकर वापस आया उसकी सही मात्रा भरें। लौटा हुआ सही कच्चा माल कभी वेस्ट में न जोड़ें!',
        tags: ['3. Receive Ready', 'Receive'],
        req: true,
      },
      {
        en: 'Step 4 — Approve QC & Pay Contractor: Open "4. Hisab & Pay". Review Issued vs Used vs Returned vs Waste, plus any Advance/Deduction. Click "Approve" ONLY after physical check — this moves good sheets into Godown Stock and locks contractor payable. Then click "Pay" to settle the NET balance.',
        hi: 'स्टेप 4 — मंज़ूरी (Approve) और पेमेंट: "4. Hisab & Pay" में दिया माल, इस्तेमाल, वापसी, वेस्ट और एडवांस/कटौती जाँचें। गिनती पक्की होने पर ही "Approve" दबाएँ — इसी से तैयार माल Godown Stock में जुड़ता है। फिर "Pay" से बचा हुआ शुद्ध (Net) पैसा चुकाएँ।',
        tags: ['4. Hisab & Pay', 'Approve', 'Pay'],
        req: true,
      },
      {
        en: 'Advance / Deduction (Kharchi to Contractor): Use the top button "+ Advance / Deduction" to record cash advance or penalty deduction. System automatically subtracts it from net payable so you never overpay.',
        hi: 'ठेकेदार एडवांस / कटौती: ऊपर "+ Advance / Deduction" बटन से एडवांस या कटौती दर्ज करें। सिस्टम खुद ही कुल बिल से घटाकर सही बकाया बताएगा ताकि ज़्यादा पेमेंट न हो।',
        tags: ['+ Advance / Deduction'],
      },
      {
        en: 'Rework & Ledger: Have rejected sheets? Open "Rework & Ledger" → classify each lot (Rework / Scrap / B-Grade). Recovered good sheets enter Godown Stock ONLY after rework is closed.',
        hi: 'रिजेक्ट पीस और सुधार (Rework): रिजेक्ट हुए पीस के लिए "Rework & Ledger" में जाकर फ़ैसला चुनें (दोबारा सुधार / स्क्रैप / B-ग्रेड)। सुधरे हुए पीस रीवर्क बंद होने पर ही Godown Stock में आएँगे।',
        tags: ['Rework & Ledger'],
      },
    ],
    rules: [
      {
        en: 'Optional Press Usage: In Receive Ready, click Add Round for each completed press round; record its start and end (IST) and optionally the machine name. Leave it empty if not supplied. Hisab & Pay → Approve/View shows all recorded rounds and timings. These records never change stock, contractor charges or payment. Contractor employee attendance is not tracked here.',
        hi: 'प्रेस उपयोग (वैकल्पिक): Receive Ready में हर पूरे प्रेस राउंड के लिए Add Round दबाएँ; शुरू और बंद होने का समय (IST) और चाहें तो मशीन का नाम दर्ज करें। ठेकेदार जानकारी न दे तो खाली छोड़ें। Hisab & Pay → Approve/View में हर राउंड और उसका समय दिखेगा। इससे स्टॉक, ठेकेदार की मजदूरी या पेमेंट नहीं बदलते। ठेकेदार के मज़दूरों की हाज़िरी यहाँ दर्ज नहीं होती।',
      },
      {
        en: 'Do NOT double-count salaries: Workers already covered under a contractor bill must NEVER be paid again in Staff & Haziri.',
        hi: 'डबल पेमेंट से बचें: जिन मज़दूरों का काम ठेकेदार के बिल में शामिल है, उन्हें Staff & Haziri से दोबारा सैलरी कभी न दें।',
      },
    ],
  },
  {
    id: 'stock',
    badge: '05',
    enTitle: 'Godown Stock (Finished Goods)',
    hiTitle: 'गोदाम स्टॉक (तैयार प्लाई / बोर्ड / डोर)',
    enSummary: 'Manage ready-to-sell finished products, rack locations, rates, and safe manual stock corrections.',
    hiSummary: 'बिकने के लिए तैयार माल, रैक नंबर, बिक्री रेट और सुरक्षित स्टॉक एडजस्टमेंट।',
    tone: 'sky',
    tabs: [
      { name: 'Ready Stock', descEn: 'All finished SKUs with sheets, Sq.Ft, sale rate, rack & status.', descHi: 'सभी तैयार आइटम, शीट संख्या, Sq.Ft, बिक्री रेट और लोकेशन।' },
      { name: 'Adjustment Log', descEn: 'Permanent history of every manual stock +/- with reason.', descHi: 'हाथ से किए हर स्टॉक बदलाव का पक्का कारण सहित रिकॉर्ड।' },
    ],
    steps: [
      {
        en: 'Add New Product (SKU): Click "Add Finished Product" → enter Product Name, Category (Plywood / Blockboard / Flush Door), Grade, Thickness, Size, Minimum Stock, Rack/Location, and Sale Rate per Sq.Ft.',
        hi: 'नया तैयार माल जोड़ें: "Add Finished Product" दबाएँ → नाम, प्रकार (Plywood / Blockboard / Flush Door), ग्रेड, मोटाई, साइज, न्यूनतम स्टॉक अलर्ट, रैक और रेट प्रति Sq.Ft भरें।',
        tags: ['Add Finished Product'],
      },
      {
        en: 'Manual Adjust Stock: Use "Adjust" ONLY for physical count mismatches, damage, or opening balance (NEVER for normal production or sales — those auto-update!). A clear Reason is mandatory.',
        hi: 'हाथ से स्टॉक बदलें (Adjust): "Adjust" बटन सिर्फ़ गिनती का फर्क, टूट-फूट या पुराने शुरुआती स्टॉक के लिए इस्तेमाल करें (रोज़ के उत्पादन या बिक्री के लिए नहीं — वो अपने आप अपडेट होते हैं!)। कारण लिखना ज़रूरी है।',
        tags: ['Adjust', 'Adjustment Log'],
        req: true,
      },
      {
        en: 'Update Sale Rate: Click "Rate" on any row to change the default selling rate per Sq.Ft. Existing past bills stay unchanged.',
        hi: 'बिक्री रेट बदलें: किसी भी लाइन पर "Rate" दबाकर नया बिक्री रेट/Sq.Ft सेट करें। पुराने बन चुके बिलों पर कोई असर नहीं पड़ता।',
        tags: ['Rate'],
      },
    ],
    rules: [
      {
        en: 'Operator Privacy: Operator sees sheet counts, Sq.Ft, and sale rate/Sq.Ft. Internal factory cost, margin %, and total godown valuation are visible ONLY to the Owner.',
        hi: 'Operator दृश्य: Operator को पीस संख्या, Sq.Ft और बिक्री रेट दिखता है। माल की अंदरूनी लागत, मुनाफ़ा % और गोदाम की कुल कीमत सिर्फ़ Owner को दिखती है।',
      },
    ],
  },
  {
    id: 'sales',
    badge: '06',
    enTitle: 'Sales & Bills, Delivery & Party Khata',
    hiTitle: 'बिक्री, बिल, डिलीवरी और पार्टी खाता',
    enSummary: 'Create GST / Non-GST bills once, dispatch cleanly, handle returns, and track party dues.',
    hiSummary: 'GST या Non-GST बिल एक बार बनाएँ, गाड़ी भेजें, माल वापसी दर्ज करें और पार्टी उधार वसूलें।',
    tone: 'indigo',
    tabs: [
      { name: '+ New Bill', descEn: 'Create GST or Non-GST sale bill. Auto-deducts Godown Stock.', descHi: 'GST या Non-GST बिक्री बिल बनाएँ। गोदाम स्टॉक अपने आप घटता है।' },
      { name: 'Bills', descEn: 'Search All / GST / Non-GST bills, Print, WhatsApp, Return, Void.', descHi: 'सभी बिल खोजें, प्रिंट, WhatsApp, वापसी (Return) या रद्द (Void) करें।' },
      { name: 'Party Due', descEn: 'Dealer khata register, credit limits, overdue & single-place payment.', descHi: 'पार्टी बकाया खाता, लिमिट, पुराना उधार और एक जगह से वसूली।' },
      { name: 'More', descEn: 'Opens Delivery Slip (Shipments & Challans), Quotes & Returns, and Inquiries.', descHi: 'इसमें Delivery Slip, Quotes & Returns और Inquiries मिलते हैं।' },
    ],
    steps: [
      {
        en: 'Create Bill (+ New Bill): Pick Party (or add new), select GST or Non-GST Bill, choose Finished Products, Qty (sheets), Rate/Sq.Ft, Freight/Loading if any, and Paid Now (enter 0 for full credit). Saving deducts Godown Stock ONCE atomically.',
        hi: 'नया बिल बनाएँ (+ New Bill): पार्टी चुनें (या नई जोड़ें), GST या Non-GST चुनें, तैयार माल, पीस, रेट/Sq.Ft, भाड़ा/लोडिंग (हो तो) और अभी मिला पैसा (पूरे उधार पर 0) भरें। सेव करते ही गोदाम स्टॉक एक बार अपने आप घट जाएगा।',
        tags: ['+ New Bill', 'GST', 'Non-GST Bill'],
        req: true,
      },
      {
        en: 'Print / Share Bill: Go to Bills tab → click the bill Print icon for PDF/print, or WhatsApp icon to send bill summary directly to the dealer.',
        hi: 'बिल प्रिंट / WhatsApp: Bills टैब में प्रिंट आइकन से बिल प्रिंट/PDF करें, या WhatsApp आइकन से सीधे पार्टी को बिल भेजें।',
        tags: ['Bills', 'WhatsApp'],
      },
      {
        en: 'Delivery Slip & Challan (More → Delivery Slip): Use "Shipment" against an existing bill when loading a truck (add Vehicle No, Transporter, LR No). Use "Challan" ONLY for non-sale goods going out (sample, repair, job return) — never make a sale bill twice!',
        hi: 'गाड़ी भेजना और चालान (More → Delivery Slip): बिक्री का माल भेजते वक्त उसी बिल से Shipment बनाएँ (गाड़ी नंबर, ट्रांसपोर्टर, LR नंबर)। बिना बिक्री जा रहे माल (सैंपल, रिपेयर) के लिए अलग Challan बनाएँ।',
        tags: ['More', 'Delivery Slip', 'Shipment Slip (Print / PDF)'],
      },
      {
        en: 'Collect Due (Party Due / Khata): Record customer payment in ONE place only! Payments entered in Khata automatically clear the oldest open bills first. View/print Passbook from the row action.',
        hi: 'बकाया वसूली (Party Due / Khata): पार्टी से मिला पैसा सिर्फ़ एक ही जगह दर्ज करें! Khata में जमा पैसा सबसे पहले पुराने खुले बिलों में लगता है। वहीं से पासबुक भी प्रिंट करें।',
        tags: ['Party Due', 'Passbook'],
        req: true,
      },
      {
        en: 'Sales Return / Void: Customer returned sheets? Click "Sales Return / Credit Note" on the bill (do NOT manually adjust stock!). Wrong bill created with zero delivery? Use "Void" with a clear reason.',
        hi: 'बिक्री वापसी या बिल रद्द: ग्राहक ने माल लौटाया? बिल पर "Sales Return / Credit Note" दबाएँ (हाथ से स्टॉक न बदलें!)। गलत बिल बन गया हो तो कारण लिखकर "Void" करें।',
        tags: ['Sales Return / Credit Note', 'Void'],
      },
    ],
  },
  {
    id: 'accounts',
    badge: '07',
    enTitle: 'Accounts & Staff (Expenses, Haziri, Salary & CA)',
    hiTitle: 'हिसाब और स्टाफ़ (खर्च, हाज़िरी, सैलरी और CA)',
    enSummary: 'Left tabs: Expenses | Staff & Haziri. Right side: CA Export with Month picker.',
    hiSummary: 'बाएँ टैब: Expenses | Staff & Haziri। दाएँ तरफ: CA Export और Month चुनने का विकल्प।',
    tone: 'rose',
    tabs: [
      { name: 'Expenses', descEn: 'Daily factory expenses (electricity, diesel, tea, repair, freight).', descHi: 'रोज़ के फैक्ट्री खर्च (बिजली, डीज़ल, चाय, मरम्मत, भाड़ा)।' },
      { name: 'Staff & Haziri', descEn: 'Own factory workers: Haziri (P/Half/A), Kharchi Advance & Salary Slips.', descHi: 'अपने कर्मचारियों की हाज़िरी (P/Half/A), खर्ची एडवांस और सैलरी पर्ची।' },
      { name: 'CA Export', descEn: 'Monthly GST B2B/B2C summary & CSV export for accountant (CA).', descHi: 'CA के लिए मासिक GST (B2B/B2C) सारांश और CSV डाउनलोड।' },
    ],
    steps: [
      {
        en: 'Log Factory Expense: In Expenses tab, click "Log Expense" → choose Date, Category (Diesel, Electricity, Repair, Maintenance, Tea/Food, Misc), Particulars, Payment Mode (Cash/Bank/UPI), and Amount. Wrong entry? Click Void with reason (stays in audit history, excluded from totals).',
        hi: 'खर्च लिखें: Expenses टैब में "Log Expense" दबाएँ → तारीख, श्रेणी (डीज़ल, बिजली, मरम्मत, चाय, आदि), विवरण, भुगतान तरीका और रकम भरें। गलत एंट्री को कारण लिखकर Void करें (टोटल से हट जाएगी, रिकॉर्ड सुरक्षित रहेगा)।',
        tags: ['Expenses', 'Void expense'],
      },
      {
        en: 'Daily Haziri (Own Workers): In Staff & Haziri → Haziri tab, pick the date and mark each OWN worker: P (Present), Half (Half-day), or A (Absent). Add new workers using "Add Factory Worker / Staff".',
        hi: 'रोज़ की हाज़िरी: Staff & Haziri → Haziri में तारीख चुनकर अपने हर कर्मचारी के आगे P (पूरा दिन), Half (आधा दिन), या A (अनुपस्थित) लगाएँ। नए कर्मचारी को "Add Factory Worker / Staff" से जोड़ें।',
        tags: ['Staff & Haziri', 'Haziri', 'P', 'Half', 'A'],
        req: true,
      },
      {
        en: 'Kharchi (Advance): In Kharchi tab, click to record cash/UPI advance taken by an employee. It automatically adjusts during salary settlement.',
        hi: 'खर्ची (एडवांस): Kharchi टैब में किसी कर्मचारी को दिया गया एडवांस लिखें। सैलरी बनाते समय यह अपने आप घट जाता है।',
        tags: ['Kharchi'],
      },
      {
        en: 'Salary Slips & Corrections: In Salary Slips tab, settle unpaid days for the period and print the payslip. If a paid day needs correction later, click "Paid Days & Corrections" modal.',
        hi: 'सैलरी पर्ची और सुधार: Salary Slips टैब में बिना भुगतान वाले दिनों की सैलरी बनाएँ और पर्ची प्रिंट करें। बाद में किसी भुगतान किए दिन में सुधार करना हो तो "Paid Days & Corrections" पॉपअप खोलें।',
        tags: ['Salary Slips', 'Paid Days & Corrections'],
      },
      {
        en: 'CA Export (Top-right button): Click "CA Export", choose the Month (e.g. 2026-12) right beside it, verify B2B (with GSTIN) & B2C totals, and download registers for the CA.',
        hi: 'CA Export (ऊपर दाएँ तरफ): "CA Export" दबाएँ, ठीक बगल में Month चुनें, B2B और B2C GST टोटल देखें और CA को भेजने के लिए रजिस्टर डाउनलोड करें।',
        tags: ['CA Export', 'Month'],
      },
    ],
  },
  {
    id: 'analytics',
    badge: '08',
    enTitle: 'Daily & Weekly (Operator) vs Profit & Advice (Owner)',
    hiTitle: 'Daily & Weekly (ऑपरेटर) बनाम Profit & Advice (ओनर)',
    enSummary: 'Operational speed tracking for Operators; deep profit/margin radar reserved for Owner.',
    hiSummary: 'ऑपरेटर के लिए आज/7-दिन का कामकाजी रिकॉर्ड; गहरी मुनाफ़ा रिपोर्ट सिर्फ़ ओनर के लिए।',
    tone: 'cyan',
    steps: [
      {
        en: 'Operator — Daily & Weekly Tab: Check "Daily (Today)" and "Weekly (7 Days)" activity — raw received, drying done, contractor outputs, sales quantities, and pending tasks. No profit margins, rupee cost breakdowns, or Owner advice appear here.',
        hi: 'Operator — Daily & Weekly टैब: "Daily (Today)" और "Weekly (7 Days)" में रोज़ और हफ़्ते भर का काम देखें — कितना माल आया, कितना सूखा, ठेकेदार ने कितना बनाया और कितने पीस बिके। यहाँ मुनाफ़ा % या लागत नहीं दिखती।',
        tags: ['Daily & Weekly', 'Daily (Today)', 'Weekly (7 Days)'],
      },
      {
        en: 'Owner Only (Locked for Operator): "Profit & Advice" (Est. Net Operating Profit Bridge, Door vs Ply Profit Mix, Raw Material Burn & Days-Left Radar, Press Scale from Add Round, PO Diffs, Contractor Waste %, Decisions, Cash vs Margin, Capacity Planner, Deep Analytics) and "Settings" (Staff & Access, Company & GST, Themes, Backups & Restore) are strictly Owner-only.',
        hi: 'सिर्फ़ Owner के लिए (Operator के पास लॉक): "Profit & Advice" (Net Operating Profit Bridge, Door vs Ply Profit Mix, Raw Material Burn / Days Left, Press Scale, PO फर्क, ठेकेदार वेस्ट %, अलर्ट, कैश बनाम मार्जिन, प्लानर) और "Settings" (स्टाफ़ लॉगिन, कंपनी/GST, थीम, बैकअप/रिस्टोर) सिर्फ़ Owner खोल सकते हैं।',
        tags: ['Profit & Advice', 'Settings'],
      },
    ],
  },
  {
    id: 'checklist',
    badge: '09',
    enTitle: 'Daily Morning-to-Evening Checklist',
    hiTitle: 'रोज़ का सुबह से शाम तक का चेकलिस्ट',
    enSummary: 'Follow this 6-point routine every day so stock, cash, and reports stay 100% accurate.',
    hiSummary: 'हर दिन ये 6 छोटे काम करें ताकि स्टॉक, कैश और हिसाब हमेशा 100% सही रहें।',
    tone: 'violet',
    steps: [
      { en: 'Morning 1 — Mark Haziri (P / Half / A) for all own factory workers in Accounts & Staff → Staff & Haziri.', hi: 'सुबह 1 — अपने सभी कर्मचारियों की हाज़िरी (P / Half / A) Staff & Haziri में लगाएँ।', tags: ['Morning'] },
      { en: 'Morning 2 — Check Godown Stock low-stock alerts & Open Purchase Orders (Purchase & Raw).', hi: 'सुबह 2 — Godown Stock में कम स्टॉक अलर्ट और Purchase & Raw में खुले PO जाँचें।', tags: ['Morning'] },
      { en: 'Daytime 1 — Receive every arriving truck against its PO (with Driver, Vehicle No, Bill No & Reject Qty).', hi: 'दिन में 1 — हर आने वाली गाड़ी का माल PO से Receive करें (ड्राइवर, गाड़ी नंबर, बिल नंबर और रिजेक्ट सहित)।', tags: ['Daytime'] },
      { en: 'Daytime 2 — Record Drying lots & Give Raw Material to contractors; raise Sales Bills & Delivery Slips immediately.', hi: 'दिन में 2 — सूखे लॉट और ठेकेदार को दिया माल लिखें; बिक्री का बिल और डिलीवरी स्लिप तुरंत बनाएँ।', tags: ['Daytime'] },
      { en: 'Evening 1 — Receive contractor ready sheets, unused returns, rejects & waste; check & Approve accurate jobs.', hi: 'शाम 1 — ठेकेदार से तैयार पीस, बचा लौटा माल, रिजेक्ट और वेस्ट चढ़ाएँ; गिनती सही होने पर Approve करें।', tags: ['Evening'] },
      { en: 'Evening 2 — Enter today’s Expenses, Kharchi, Supplier Payments, and Party Due collections; check Daily & Weekly; then Sign Out.', hi: 'शाम 2 — दिन के खर्च, खर्ची, सप्लायर भुगतान और पार्टी वसूली दर्ज करें; Daily & Weekly देखें; फिर Sign Out करें।', tags: ['Evening'] },
    ],
  },
  {
    id: 'mistakes',
    badge: '10',
    enTitle: 'Common Mistakes & Quick Fixes',
    hiTitle: 'आम गलतियाँ और उनके तुरंत हल',
    enSummary: 'Avoid these 7 mistakes to keep factory accounts mistake-free.',
    hiSummary: 'ये 7 गलतियाँ न करें ताकि फैक्ट्री का हिसाब कभी गड़बड़ न हो।',
    tone: 'rose',
    steps: [
      { en: 'Mistake: Entering PO rate instead of actual bill rate on Receive. Fix: Always enter actual arrived qty & bill rate; the app auto-logs the PO difference for the Owner.', hi: 'गलती: माल रिसीव करते वक्त PO वाला पुराना रेट भर देना। सही तरीका: हमेशा असली आई मात्रा और असली बिल रेट भरें — फर्क खुद रिकॉर्ड हो जाएगा।', req: true },
      { en: 'Mistake: Putting unused returned raw material inside Waste. Fix: Enter unused raw in "Returned" so it returns safely to Godown Raw Stock.', hi: 'गलती: बचे हुए लौटे कच्चे माल को वेस्ट में लिख देना। सही तरीका: बचा माल हमेशा "Returned" कॉलम में भरें ताकि वह स्टॉक में वापस जुड़ जाए।' },
      { en: 'Mistake: Recording a customer payment in BOTH Bills and Party Due (Khata). Fix: Enter each collection ONCE in Party Due — it clears oldest bills automatically.', hi: 'गलती: एक ही ग्राहक वसूली को बिल और Khata दोनों जगह लिखना। सही तरीका: वसूली सिर्फ़ एक बार Party Due में दर्ज करें।' },
      { en: 'Mistake: Using Stock → Adjust for normal production, sales, or customer returns. Fix: Production comes from Contractor Approve, Sales deducts on Bill, Returns use Sales Return / Credit Note.', hi: 'गलती: सामान्य उत्पादन, बिक्री या वापसी के लिए Godown Stock → Adjust दबाना। सही तरीका: उनके अपने बटन (Approve / + New Bill / Sales Return) ही इस्तेमाल करें।' },
      { en: 'Mistake: Paying contractor workers again in Staff & Haziri. Fix: Staff & Haziri is ONLY for own factory staff (drying, sorting, helper, office).', hi: 'गलती: ठेकेदार के मज़दूरों को Staff & Haziri में भी सैलरी देना। सही तरीका: Staff & Haziri सिर्फ़ कंपनी के अपने कर्मचारियों के लिए है।' },
      { en: 'Mistake: Screen looks stuck or old after an app update. Fix: Finish your open entry, then press Ctrl + Shift + R (hard refresh) on PC or reload the browser tab.', hi: 'गलती: ऐप अपडेट के बाद पेज अटका या पुराना दिखना। सही तरीका: खुली एंट्री सेव करके PC पर Ctrl + Shift + R दबाएँ या टैब रीलोड करें।' },
      { en: 'Mistake: Forgot Operator password. Fix: Ask the Owner to open Settings → Staff & Access → generate a Reset Code, then reset your password on the login screen.', hi: 'गलती: Operator पासवर्ड भूल जाना। सही तरीका: Owner से Settings → Staff & Access से Reset Code मँगाकर लॉगिन स्क्रीन पर नया पासवर्ड सेट करें।' },
    ],
  },
];

const TONE_BADGE = {
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  orange: 'bg-orange-100 text-orange-800 border-orange-200',
  sky: 'bg-sky-100 text-sky-800 border-sky-200',
  indigo: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  rose: 'bg-rose-100 text-rose-800 border-rose-200',
  cyan: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  violet: 'bg-violet-100 text-violet-800 border-violet-200',
};

export function OperatorGuideContent({ theme = {}, showToast }) {
  const [lang, setLang] = useState('both'); // 'both' | 'en' | 'hi'
  const [activeSection, setActiveSection] = useState('all');
  const [query, setQuery] = useState('');

  const main = theme.textMain || 'text-stone-900';
  const soft = theme.textSoft || 'text-stone-700';
  const muted = theme.textMuted || 'text-stone-500';
  const card = theme.cardBg || 'bg-white border border-stone-200 shadow-sm';
  const subtle = theme.subtleBg || 'bg-stone-50 border border-stone-200 text-stone-900';
  const input = theme.inputBg || 'border border-stone-300 bg-white text-stone-900';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GUIDE_SECTIONS.filter((sec) => {
      if (activeSection !== 'all' && sec.id !== activeSection) return false;
      if (!q) return true;
      const haystack = [
        sec.enTitle,
        sec.hiTitle,
        sec.enSummary,
        sec.hiSummary,
        ...(sec.tabs || []).flatMap((t) => [t.name, t.descEn, t.descHi]),
        ...(sec.steps || []).flatMap((s) => [s.en, s.hi, ...(s.tags || [])]),
        ...(sec.rules || []).flatMap((r) => [r.en, r.hi]),
        ...(sec.fields || []).flatMap((f) => [f.field, f.noteEn, f.noteHi]),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeSection, query]);

  const handleCopyGuide = async () => {
    const lines = [
      'SSM INFRATECH ERP — OPERATOR GUIDE (ENGLISH + HINDI)',
      '====================================================',
      '',
    ];
    for (const sec of filtered) {
      lines.push(`${sec.badge}. ${sec.enTitle} | ${sec.hiTitle}`);
      if (lang !== 'hi') lines.push(`   ${sec.enSummary}`);
      if (lang !== 'en') lines.push(`   ${sec.hiSummary}`);
      if (sec.tabs?.length) {
        lines.push('   Tabs:');
        for (const t of sec.tabs) {
          lines.push(`   - ${t.name}: ${lang !== 'hi' ? t.descEn : ''}${lang === 'both' ? ' / ' : ''}${lang !== 'en' ? t.descHi : ''}`);
        }
      }
      for (const s of sec.steps || []) {
        if (lang !== 'hi') lines.push(`   • ${s.en}`);
        if (lang !== 'en') lines.push(`   • ${s.hi}`);
      }
      for (const r of sec.rules || []) {
        if (lang !== 'hi') lines.push(`   ! ${r.en}`);
        if (lang !== 'en') lines.push(`   ! ${r.hi}`);
      }
      lines.push('');
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast?.('Operator Guide copied! Paste in WhatsApp or Notes.');
    } catch {
      showToast?.('Copy blocked by browser.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Controls Bar */}
      <div className={`rounded-2xl p-3 space-y-2.5 ${subtle}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-black/5 w-fit">
            {[
              { id: 'both', label: 'Both / दोनों' },
              { id: 'en', label: 'English' },
              { id: 'hi', label: 'हिन्दी' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLang(opt.id)}
                className={`px-3 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
                  lang === opt.id ? 'bg-amber-500 text-zinc-950 shadow-sm' : `${soft} hover:bg-black/5`
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 sm:max-w-sm">
            <div className="relative flex-1">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${muted}`} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={lang === 'hi' ? 'गाइड में खोजें... (PO, GST, खर्ची)' : 'Search guide... (PO, GST, Kharchi)'}
                className={`w-full pl-8 pr-3 py-1.5 rounded-xl text-xs ${input}`}
              />
            </div>
            <button
              type="button"
              onClick={handleCopyGuide}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>
          </div>
        </div>

        {/* Section Jump Pills */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSection('all')}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition ${
              activeSection === 'all' ? 'bg-slate-900 text-white' : `bg-white/70 border border-black/10 ${soft} hover:bg-white`
            }`}
          >
            All ({GUIDE_SECTIONS.length})
          </button>
          {GUIDE_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition ${
                activeSection === sec.id ? 'bg-slate-900 text-white' : `bg-white/70 border border-black/10 ${soft} hover:bg-white`
              }`}
            >
              {sec.badge}. {lang === 'hi' ? sec.hiTitle.split('(')[0].trim() : sec.enTitle.split('(')[0].trim()}
            </button>
          ))}
        </div>
      </div>

      {/* Guide Flow Ribbon */}
      {activeSection === 'all' && !query.trim() && (
        <div className={`rounded-2xl p-3 border ${card} flex flex-wrap items-center justify-center gap-2 text-[11px] font-extrabold`}>
          {[
            ['PO / Direct', 'खरीद'],
            ['Dry / Sort', 'सुखाना'],
            ['Contractor', 'ठेकेदार'],
            ['Approve QC', 'मंज़ूरी'],
            ['Godown Stock', 'गोदाम'],
            ['Sales & Khata', 'बिक्री/खाता'],
          ].map(([en, hi], i, arr) => (
            <React.Fragment key={en}>
              <span className={`px-2.5 py-1 rounded-xl ${subtle}`}>
                {lang !== 'hi' && <span>{en}</span>}
                {lang === 'both' && <span className="opacity-50 mx-1">·</span>}
                {lang !== 'en' && <span>{hi}</span>}
              </span>
              {i < arr.length - 1 && <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${muted}`} />}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Sections */}
      {filtered.length === 0 ? (
        <div className={`rounded-2xl p-8 text-center text-xs font-semibold ${card} ${muted}`}>
          No matching guide step found for &ldquo;{query}&rdquo;. Clear search to view all 10 sections.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((sec) => (
            <section key={sec.id} className={`rounded-2xl overflow-hidden ${card}`}>
              <div className="px-4 py-3 border-b border-black/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-black font-mono shrink-0 mt-0.5 ${TONE_BADGE[sec.tone] || TONE_BADGE.amber}`}>
                    {sec.badge}
                  </span>
                  <div className="min-w-0">
                    {lang !== 'hi' && <h3 className={`text-sm font-black leading-snug ${main}`}><FlowText text={sec.enTitle} /></h3>}
                    {lang !== 'en' && (
                      <h4 className={`${lang === 'both' ? `text-xs font-extrabold ${soft}` : `text-sm font-black ${main}`} leading-snug`}>
                        <FlowText text={sec.hiTitle} />
                      </h4>
                    )}
                    {lang !== 'hi' && <p className={`text-[11px] mt-0.5 ${muted}`}><FlowText text={sec.enSummary} /></p>}
                    {lang !== 'en' && <p className={`text-[11px] ${muted}`}><FlowText text={sec.hiSummary} /></p>}
                  </div>
                </div>
              </div>

              <div className="p-4 space-y-3">
                {/* Tabs Grid */}
                {sec.tabs && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 items-stretch">
                    {sec.tabs.map((tab) => (
                      <div key={tab.name} className={`rounded-xl p-2.5 border ${subtle} h-full`}>
                        <div className="text-[11px] font-black font-mono text-amber-700">{tab.name}</div>
                        {lang !== 'hi' && <p className={`text-[11px] mt-0.5 ${main}`}><FlowText text={tab.descEn} /></p>}
                        {lang !== 'en' && <p className={`text-[11px] mt-0.5 ${soft}`}><FlowText text={tab.descHi} /></p>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Steps */}
                <div className="space-y-2">
                  {sec.steps.map((step, idx) => (
                    <div key={idx} className={`rounded-xl p-3 border ${step.req ? 'border-amber-300/70 bg-amber-50/40' : 'border-black/10'} space-y-1.5`}>
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${step.req ? 'text-amber-600' : 'text-emerald-600'}`} />
                        <div className="space-y-1 min-w-0 flex-1 text-xs leading-relaxed">
                          {lang !== 'hi' && <p className={`font-semibold ${main}`}><FlowText text={step.en} /></p>}
                          {lang !== 'en' && <p className={`${lang === 'both' ? soft : `font-semibold ${main}`}`}><FlowText text={step.hi} /></p>}
                        </div>
                      </div>
                      {(step.tags?.length || step.req) && (
                        <div className="flex flex-wrap items-center gap-1.5 pl-6">
                          {step.req && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-black uppercase">
                              {lang === 'hi' ? 'ज़रूरी' : 'Important'}
                            </span>
                          )}
                          {(step.tags || []).map((tag) => (
                            <span key={tag} className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold border border-black/10 ${subtle}`}>
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Required vs Optional Field Table */}
                {sec.fields && (
                  <div className="overflow-x-auto rounded-xl border border-black/10">
                    <table className="w-full text-xs">
                      <thead className="bg-black/5">
                        <tr>
                          <th className={`px-3 py-2 text-left text-[10px] font-black uppercase ${muted}`}>Fields</th>
                          <th className={`px-3 py-2 text-left text-[10px] font-black uppercase ${muted}`}>Status</th>
                          <th className={`px-3 py-2 text-left text-[10px] font-black uppercase ${muted}`}>{lang === 'hi' ? 'कारण / नोट' : 'Why / Note'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/10">
                        {sec.fields.map((f) => (
                          <tr key={f.field}>
                            <td className={`px-3 py-2 font-bold ${main}`}>{f.field}</td>
                            <td className="px-3 py-2">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  f.type.startsWith('Required') ? 'bg-rose-100 text-rose-800' : f.type === 'Recommended' ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-700'
                                }`}
                              >
                                {f.type}
                              </span>
                            </td>
                            <td className={`px-3 py-2 ${soft}`}>
                              {lang !== 'hi' && <span>{f.noteEn}</span>}
                              {lang === 'both' && <span className="opacity-50"> · </span>}
                              {lang !== 'en' && <span>{f.noteHi}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Rules / Warnings */}
                {sec.rules && (
                  <div className="space-y-2">
                    {sec.rules.map((rule, rIdx) => (
                      <div key={rIdx} className="rounded-xl p-3 bg-rose-50 border border-rose-200 text-rose-950 flex items-start gap-2 text-xs leading-relaxed">
                        {rIdx === 0 ? <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />}
                        <div className="space-y-0.5">
                          {lang !== 'hi' && <p className="font-semibold">{rule.en}</p>}
                          {lang !== 'en' && <p className={lang === 'both' ? 'text-rose-900' : 'font-semibold'}>{rule.hi}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      <div className={`rounded-xl px-3 py-2 text-[11px] flex items-center justify-between gap-2 ${subtle}`}>
        <span className="inline-flex items-center gap-1.5 font-bold">
          <BookOpen className="w-3.5 h-3.5 text-amber-600" />
          SSM Infratech ERP · Latest Build Bilingual Guide (EN + HI)
        </span>
        <span className={muted}>Owner &amp; Operator Reference</span>
      </div>
    </div>
  );
}

export default OperatorGuideContent;
