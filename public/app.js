/* Shaheer Studio Online — frontend logic.
   No framework. All data comes from /api (cookies carry the session).
   No secret, account name or provider name is ever shown in this UI. */
(function () {
  'use strict';

  /* ---------------- Constants ---------------- */
  var PLANS = [
    { credits: 1000, price: 3, tag: '' },
    { credits: 2500, price: 5, tag: 'Popular' },
    { credits: 4000, price: 7, tag: '' }
  ];
  var THEME_VIDEOS = { cars: 'themes/cars-city.mp4', montage: 'themes/montage.mp4' };
  var LS_THEME = 'sso_theme';
  var LS_VOLUME = 'sso_volume';

  /* ---------------- State ---------------- */
  var state = {
    config: null,
    customer: null,
    walletBalance: null,
    catalog: null,
    plans: PLANS.slice(),
    theme: 'cars',
    volume: 70,
    muted: true,
    prevVolume: 70,
    challengeId: null,
    loginEmail: '',
    codeExpiresAt: 0,
    countdownTimer: null,
    videoSel: { seconds: 5, aspect: '9:16', resolution: '480p' },
    imageSize: '1024x1024',
    lang: 'ur',
    billing: 'onetime',
    monthlyPlans: null,
    referralCode: '',
    reviewRating: 5,
    myReview: null,
    lastReviews: [],
    notifUnread: 0,
    chatHistory: [],
    chatBusy: false,
    adminAuthed: false,
    recaptchaWidgetId: null,
    recaptchaLoading: false,
    recaptchaReady: false,
    recaptchaFailed: false
  };

  /* ---------------- Helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function show(el) { if (el) el.hidden = false; }
  function hide(el) { if (el) el.hidden = true; }
  function fmt(n) {
    if (n === null || n === undefined || isNaN(Number(n))) return '—';
    return Number(n).toLocaleString('en-US');
  }
  function money(n) {
    if (n === null || n === undefined || isNaN(Number(n))) return '—';
    return '$' + Number(n);
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pick(obj, keys) {
    if (!obj) return undefined;
    for (var i = 0; i < keys.length; i++) {
      if (obj[keys[i]] !== undefined && obj[keys[i]] !== null) return obj[keys[i]];
    }
    return undefined;
  }
  function asArray(data, keys) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object') {
      for (var i = 0; i < keys.length; i++) {
        if (Array.isArray(data[keys[i]])) return data[keys[i]];
      }
    }
    return [];
  }
  function errMsg(err, fallback) {
    if (err && err.message) return err.message;
    if (typeof err === 'string') return err;
    return fallback || t('errGeneric');
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 4500);
  }


  /* ---------------- i18n (Urdu / English) ---------------- */
  var LS_LANG = 'sso_lang';
  var LS_REF = 'sso_ref';
  var I18N = {
    ur: {
      themeLabel: 'Theme:', volumeLabel: 'Volume',
      heroPill: 'Online Studio — Video • Image • Chat',
      heroTitle1: 'Apni video, image aur chat — ', heroTitle2: 'sab ek jagah.',
      heroSub: 'Credits lein, apna prompt likhein, aur Studio se video, image ya chat banwayein. Gallery mein apni tamam creations mehfooz rahein gi.',
      poolLabel: 'Pool mein kul credits', poolLive: 'Pool live hai', poolUnavailable: 'abhi available nahi', poolLoading: 'Load ho raha hai…',
      btnStart: 'Login / Shuru karein', btnPlans: 'Plans dekhein',
      heroNote: 'Login ke baad hi Video, Image aur Chat Studio khulta hai.',
      plansTitle: 'Credit Plans',
      plansSub: 'Signup par 10 free welcome credits milte hain — buying / payment jald aa raha hai.',
      billingOnetime: 'One-time', billingMonthly: 'Monthly',
      plansNote: 'Buying jald aa raha hai — payment abhi available nahi hai. Signup par 10 free welcome credits milte hain.',
      monthlyNote: 'Monthly subscriptions jald aa rahi hain — payment abhi available nahi hai.',
      planDesc: 'Video, Image aur Chat — jo chahiye banayein.',
      planComingSoon: 'Jald aa raha hai', planMonthlySuffix: '/month',
      demoTitle: 'Demo Gallery', demoSub: 'Studio se banayi gayi asli videos — dekhein aur download karein.',
      downloadBtn: 'Download', downloadBtn2: 'Download', downloadBtn3: 'Download', downloadBtn4: 'Download',
      reviewsTitle: 'Reviews', reviewsSub: 'Customers kya kehte hain.',
      reviewsLoading: 'Reviews load ho rahe hain…', reviewsLoading2: 'Reviews load ho rahe hain…',
      reviewsEmpty: 'Abhi koi review nahi hai — pehle review dene wale baniye!',
      reviewsLoadFail: 'Reviews load nahi hue — dobara koshish karein.',
      howTitle: 'Kaise kaam karta hai?', howSub: '4 asaan steps — bas itna hi.',
      step1Title: 'Login karein', step1Text: 'Google se login karein ya email par code mangwayein, phir human check poora karein.',
      step2Title: 'Credits lein', step2Text: 'Signup par 10 free credits milte hain, buying jald aa rahi hai.',
      step3Title: 'Banayein', step3Text: 'Video Studio, Image Studio ya Chat mein prompt likhein, model chunein aur generate karein.',
      step4Title: 'Download karein', step4Text: 'Apni tamam videos aur images Gallery mein milen gi — wahan se download kar sakte hain.',
      loginHowTitle: 'Login kaise karein?', loginHowSub: 'Teen steps — sirf 2 minute.',
      loginHow1Title: 'Google ya Email', loginHow1Text: '“Continue with Google” dabayein, ya apni email likh kar code mangwayein.',
      loginHow2Title: 'Email Code', loginHow2Text: '6-digit code aap ki Gmail par ayega. 10 minute mein code enter karein.',
      loginHow3Title: 'Human Check', loginHow3Text: '“I’m not a robot” wala check poora karein — is se fake aur robot logins rukte hain.',
      faqTitle: 'Aksar pooche gaye sawal',
      faq1Q: 'Credits kya hote hain?', faq1A: 'Credits Studio ki currency hain. Har video, image ya chat message ke liye kuch credits lagte hain — model ke saath us ki cost pehle se dikhai jati hai.',
      faq2Q: 'Payment kab aayegi?', faq2A: 'Buying / payment jald aa rahi hai — abhi payment available nahi hai. Filhal har naye signup par 10 free welcome credits milte hain, aur owner aap ke account mein credits add kar sakta hai.',
      faq3Q: 'Video banne mein kitna waqt lagta hai?', faq3A: 'Model aur video ki length par depend karta hai — aam tor par kuch seconds se 1–2 minute. Video tayyar hote hi Gallery mein aa jati hai.',
      faq4Q: 'Login zaroori kyun hai?', faq4A: 'Aap ke credits, orders aur Gallery aap ke account se jure hote hain — is liye pehle login zaroori hai. Login ke baghair studio nazar nahi ata.',
      faq5Q: 'Video fail ho jaye to credits wapas milen ge?', faq5A: 'Ji — credits sirf tab kat-te hain jab generation kamyab ho. Agar video ya image nahi bani to credits wapas mil jate hain.',
      backHome: '← Wapas (Home)', backHome2: '← Wapas (Home)',
      loginTitle: 'Login karein', loginSub: 'Studio kholne ke liye pehle login zaroori hai.',
      loginStep1: 'Google / Email', loginStep2: 'Email Code', loginStep3: 'Human Check',
      googleBtn: 'Continue with Google', googleNote: 'Google se seedha login — koi password nahi.',
      googleNoteUnavailable: 'Google login abhi available nahi — email se login karein.',
      orEmail: 'ya email se login karein', emailLabel: 'Email address',
      emailPlaceholder: 'apki.email@gmail.com', emailHint: 'Code isi email par bheja jayega.',
      referralLabel: 'Referral code (agar kisi ne diya ho)', referralPlaceholder: 'REF-XXXX',
      sendCodeBtn: 'Code bhejein', codeSentText: '6-digit code', codeSentText2: 'par bheja gaya hai.',
      codeLabel: 'Verification Code', timeLeft: 'Waqt baqi:', codeAttempts: 'Mehdood koshishen allowed hain — ghalat code par dobara try karein.',
      toStep3Btn: 'Aagay — Human Check', resendBtn: 'Dobara code bhejein', changeEmailBtn: 'Email badlein',
      step3Text: 'Aakhri step — sabit karein ke aap insaan hain, robot nahi.',
      humanNoticeTitle: 'Human check abhi configure nahi hua — owner jald lagayega.',
      humanNoticeText: 'Aap abhi bhi aagay barh kar login mukammal kar sakte hain.',
      verifyBtn: 'Login mukammal karein', backToCodeBtn: '← Code wapas dekhein',
      termsConsentUr: 'Login karke aap <a href="terms-ur.html">Terms</a> aur <a href="privacy-ur.html">Privacy Policy</a> se ittefaq karte hain.',
      walletPillLabel: 'Wallet:', creditsWord: 'credits', creditsWord2: 'credits', logoutBtn: 'Logout',
      notifTitle: 'Notifications', closeBtn: 'Band karein', notifLoading: 'Notifications load ho rahi hain…',
      notifEmpty: 'Abhi koi notification nahi hai.', notifLoadFail: 'Notifications load nahi hui — dobara koshish karein.',
      tabVideo: 'Video Studio', tabImage: 'Image Studio', tabChat: 'Chat', tabGallery: 'Gallery', tabWallet: 'Wallet', tabReviews: 'Reviews',
      videoTitle: 'Video Studio', videoSub: 'Prompt likhein, model chunein — video tayyar ho jayegi.',
      promptLabel: 'Prompt', promptLabel2: 'Prompt', videoPromptPh: 'Misaal: Aik chhota bacha hansi mazak kar raha hai, colourful background…',
      modelLabel: 'Model', modelLabel2: 'Model', modelLabel3: 'Model',
      catalogLoading: 'Catalog load ho raha hai…', catalogLoading2: 'Catalog load ho raha hai…', catalogLoading3: 'Catalog load ho raha hai…',
      catalogFail: 'Catalog load nahi hua — dobara koshish karein.', catalogFail2: 'Catalog load nahi hua — dobara koshish karein.', catalogFail3: 'Catalog load nahi hua — dobara koshish karein.',
      catalogFailOpt: 'Catalog load nahi hua', noModel: 'Koi model nahi mila',
      secondsLabel: 'Seconds', aspectLabel: 'Aspect Ratio', resolutionLabel: 'Resolution',
      costPickModel: 'Model chunein — cost yahan dikhe gi.', costPickModel2: 'Model chunein — cost yahan dikhe gi.',
      costEst: 'Andaza cost: ', costUnknown: 'pata nahi', costBalance: 'Aap ka balance: ',
      lowCreditsWarn: ' — Credits kam hain! Signup par 10 free credits milte hain — buying jald aa rahi hai.',
      videoSubmitBtn: 'Video banayein', videoProgress: 'Video ban raha hai… barae meherbani intezar karein.',
      imageTitle: 'Image Studio', imageSub: 'Prompt likhein, model chunein — image tayyar ho jayegi.',
      imagePromptPh: 'Misaal: Aik khoobsurat sunset, paharon ke upar, painting style…',
      sizeLabel: 'Size', imageSubmitBtn: 'Image banayein', imageProgress: 'Image ban rahi hai… barae meherbani intezar karein.',
      chatTitle: 'Chat', chatSub: 'Model chunein aur sawal poochein — jawab yahin milega.',
      chatEmpty: 'Abhi koi baat-cheet nahi — neeche apna pehla message likhein.',
      chatInputPh: 'Apna message likhein…', chatSendBtn: 'Bhejein',
      galleryTitle: 'Gallery', gallerySub: 'Aap ki tamam videos aur images yahin mehfooz hain.',
      refreshBtn: 'Refresh', refreshBtn2: 'Refresh', galleryLoading: 'Gallery load ho rahi hai…',
      galleryEmptyTitle: 'Abhi Gallery khaali hai.',
      galleryEmptyText: 'Video ya Image Studio se pehli creation banayein — woh yahan ayegi.',
      galleryLoadFailTitle: 'Gallery load nahi hui.', galleryLoadFailText: 'Refresh dabayein ya dobara login karein.',
      walletTitle: 'Wallet', walletBalanceLabel: 'Aap ka balance',
      walletComingSoon: 'Buying jald aa raha hai — payment abhi available nahi hai. Signup par 10 free welcome credits milte hain.',
      promoTitle: 'Promo Code', promoPlaceholder: 'PROMO-CODE', applyBtn: 'Apply',
      promoEnterCode: 'Pehle promo code likhein.', promoSuccess: '{n} bonus credits mil gaye!',
      referralTitle: 'Referral — doston ko invite karein', referralYourCode: 'Aap ka referral code:',
      referralLinkLabel: 'Share link:', copyLinkBtn: 'Link copy karein', linkCopied: 'Link copy ho gaya!',
      referralStats: '{referred} dost, {bonus} bonus credits',
      phoneTitle: 'SMS Alerts', phoneLabel: 'SMS alerts ke liye mobile number (optional)',
      phonePlaceholder: '03XX-XXXXXXX', saveBtn: 'Save',
      phoneSaved: 'Mobile number save ho gaya!', phoneEnter: 'Mobile number likhein.',
      orderHistoryTitle: 'Order History', ordersLoading: 'Orders load ho rahe hain…', ordersLoading2: 'Orders load ho rahe hain…',
      ordersEmpty: 'Abhi koi order nahi hai.', ordersLoadFail: 'Orders load nahi hue — dobara koshish karein.',
      walletTxTitle: 'Wallet Transactions', txLoading: 'Transactions load ho rahi hain…',
      txEmpty: 'Abhi koi transaction nahi hai.', walletLoadFail: 'Wallet load nahi hua — dobara koshish karein.',
      reviewsAppTitle: 'Reviews', reviewsAppSub: 'Apna tajurba share karein — pehle Studio se koi video ya image banayein.',
      ratingLabel: 'Rating', reviewTextLabel: 'Aap ka review (max 500 characters)',
      reviewTextPh: 'Studio kaisa laga?…', reviewSubmitBtn: 'Review bhejein', allReviewsTitle: 'Tamam Reviews',
      reviewNeedCreation: 'Pehle Studio se koi video/image banayein, phir review de sakte hain.',
      reviewSent: 'Review bhej diya gaya — shukriya!', reviewEnterText: 'Pehle review likhein.',
      myReviewTitle: 'Aap ka review',
      ownerTitle: 'Owner Area', ownerSub: 'Sirf owner ke liye — apna PIN likhein.',
      ownerPinLabel: 'Owner PIN', ownerLoginBtn: 'Owner Login',
      ownerDashTitle: 'Owner Dashboard', ownerDashSub: 'Customers, orders aur sales — ek nazar mein.',
      ovCustomers: 'Customers', ovOrders: 'Orders', ovRevenue: 'Sales Revenue', ovCreditsSold: 'Credits Sold', ovPool: 'Pool Total',
      ownerOrdersTitle: 'Orders',
      footerTag: 'Video • Image • Chat — sab ek jagah.',
      footPlans: 'Plans', footLogin: 'Login', footTerms: 'Terms', footRefund: 'Refund Policy', footPrivacy: 'Privacy Policy', footOwner: 'Owner',
      footerCopy: '© 2026 Shaheer Studio Online. Tamam huqooq mehfooz hain.',
      errGeneric: 'Kuch ghalat ho gaya — dobara koshish karein.',
      sessionExpired: 'Session khatam ho gaya — dobara login karein.',
      loginSuccess: 'Login kamyab — khush amdeed!', logoutDone: 'Logout ho gaya.',
      codeResent: 'Naya code bhej diya gaya hai.',
      codeExpired: 'Code expire ho gaya — “Dobara code bhejein” dabayein.',
      emailInvalid: 'Sahi email address likhein — misaal: apki.email@gmail.com',
      codeSendFail: 'Code nahi bheja ja saka — email check kar ke dobara koshish karein.',
      codeInvalid: 'Pehle 6-digit code theek se likhein (Step 2 par wapas jayein).',
      sessionGone: 'Session khatam ho gaya — dobara code mangwayein.',
      humanCheckFirst: 'Pehle human check poora karein — “I’m not a robot” wala box tick karein.',
      verifyFail: 'Code ghalat hai ya expire ho gaya — dobara koshish karein.',
      googleFail: 'Google login fail ho gaya — email se login karein.',
      googleLinkFail: 'Google login ka link nahi mila.',
      googleUnavailable: 'Google login abhi available nahi — email se login karein.',
      promptFirst: 'Pehle prompt likhein.', modelFirst: 'Pehle model chunein — catalog load nahi hua to dobara koshish karein.',
      videoFail: 'Video nahi ban saki — dobara koshish karein. Credits sirf kamyab generation par kat-te hain.',
      imageFail: 'Image nahi ban saki — dobara koshish karein. Credits sirf kamyab generation par kat-te hain.',
      messageFirst: 'Pehle message likhein.', chatNoReply: 'Jawab nahi mila — dobara koshish karein.',
      requestFail: 'Request fail ho gaya (HTTP {n})',
      humanLoadFailTitle: 'Human check load nahi hua — internet check kar ke dobara koshish karein.',
      humanLoadFailText: 'Aap phir bhi aagay barh sakte hain; agar verify fail ho to dobara try karein.',
      codeEnter: '6-digit code likhein — code aap ki email par aya hoga.',
      typingText: 'Jawab likha ja raha hai…',
      videoReady: 'Video tayyar hai!', videoReadyGallery: 'Video tayyar hai — Gallery mein check karein.',
      creditsCharged: '{n} credits charge hue.', galleryToo: 'Gallery mein bhi mehfooz hai.',
      videoStillMaking: 'Video abhi bhi ban raha hai — Gallery tab mein check karein.',
      videoFailed: 'Video nahi ban saki.', creditsRefunded: '{n} credits wapas kar diye gaye hain.',
      creditsRefundedGeneric: 'Credits wapas kar diye gaye hain.', tryAgain: 'Dobara koshish karein.',
      videoMaking: 'Video ban raha hai…', jobSubmitted: 'Job submit ho gaya hai',
      imageProcessing: 'Image process ho rahi hai', imageReady: 'Image tayyar hai!',
      imageRequestSent: 'Request bhej di gayi — natija Gallery mein check karein.',
      downloadSoon: 'Download jald available hoga',
      overviewFail: 'Overview load nahi hua — dobara koshish karein.',
      adminOrdersEmpty: 'Abhi koi order nahi hai.', adminOrdersFail: 'Orders load nahi hue — dobara koshish karein.',
      pinFirst: 'PIN likhein.', pinWrong: 'PIN ghalat hai — dobara koshish karein.',
      ownerSessionGone: 'Session khatam — dobara PIN likhein.',
      fulfilDone: 'Order fulfil ho gaya — credits customer ko mil gaye.', rejectDone: 'Order reject kar diya gaya.',
      actionFail: 'Action fail ho gaya — dobara koshish karein.',
      fulfilBtn: 'Fulfil — credits dein', rejectBtn: 'Reject',
      welcomePrefix: 'Assalam-o-Alaikum, ', welcomeGuest: 'Mehmaan',
      soundOff: '🔇 Sound: Off', soundOn: '🔊 Sound: On', soundBand: '🔇 Sound: Band theme',
      downloadLink: 'Download karein', videoType: 'Video', imageType: 'Image',
      starsLabel: 'stars'
    },
    en: {
      themeLabel: 'Theme:', volumeLabel: 'Volume',
      heroPill: 'Online Studio — Video • Image • Chat',
      heroTitle1: 'Your video, image and chat — ', heroTitle2: 'all in one place.',
      heroSub: 'Get credits, write your prompt, and let the Studio make your video, image or chat. All your creations stay safe in your Gallery.',
      poolLabel: 'Total credits in the pool', poolLive: 'Pool is live', poolUnavailable: 'not available right now', poolLoading: 'Loading…',
      btnStart: 'Log in / Get started', btnPlans: 'See plans',
      heroNote: 'Video, Image and Chat Studio only opens after you log in.',
      plansTitle: 'Credit Plans',
      plansSub: 'You get 10 free welcome credits on signup — buying / payment is coming soon.',
      billingOnetime: 'One-time', billingMonthly: 'Monthly',
      plansNote: 'Buying is coming soon — payment is not available yet. You get 10 free welcome credits on signup.',
      monthlyNote: 'Monthly subscriptions are coming soon — payment is not available yet.',
      planDesc: 'Video, Image and Chat — make whatever you need.',
      planComingSoon: 'Coming soon', planMonthlySuffix: '/month',
      demoTitle: 'Demo Gallery', demoSub: 'Real videos made in the Studio — watch and download them.',
      downloadBtn: 'Download', downloadBtn2: 'Download', downloadBtn3: 'Download', downloadBtn4: 'Download',
      reviewsTitle: 'Reviews', reviewsSub: 'What customers say.',
      reviewsLoading: 'Loading reviews…', reviewsLoading2: 'Loading reviews…',
      reviewsEmpty: 'No reviews yet — be the first to leave one!',
      reviewsLoadFail: 'Reviews could not be loaded — please try again.',
      howTitle: 'How does it work?', howSub: '4 easy steps — that is all.',
      step1Title: 'Log in', step1Text: 'Log in with Google or get a code by email, then complete the human check.',
      step2Title: 'Get credits', step2Text: 'You get 10 free credits on signup; buying is coming soon.',
      step3Title: 'Create', step3Text: 'Write a prompt in Video Studio, Image Studio or Chat, choose a model and generate.',
      step4Title: 'Download', step4Text: 'All your videos and images are in the Gallery — download them from there.',
      loginHowTitle: 'How to log in?', loginHowSub: 'Three steps — just 2 minutes.',
      loginHow1Title: 'Google or Email', loginHow1Text: 'Press “Continue with Google”, or write your email and get a code.',
      loginHow2Title: 'Email Code', loginHow2Text: 'A 6-digit code will arrive in your Gmail. Enter it within 10 minutes.',
      loginHow3Title: 'Human Check', loginHow3Text: 'Complete the “I’m not a robot” check — it stops fake and robot logins.',
      faqTitle: 'Frequently asked questions',
      faq1Q: 'What are credits?', faq1A: 'Credits are the Studio currency. Every video, image or chat message costs some credits — the cost is shown with the model before you generate.',
      faq2Q: 'When is payment coming?', faq2A: 'Buying / payment is coming soon — payment is not available yet. For now, every new signup gets 10 free welcome credits, and the owner can add credits to your account.',
      faq3Q: 'How long does a video take to make?', faq3A: 'It depends on the model and the video length — usually a few seconds to 1–2 minutes. The video appears in your Gallery as soon as it is ready.',
      faq4Q: 'Why is login required?', faq4A: 'Your credits, orders and Gallery are linked to your account — so login comes first. The studio is not visible without login.',
      faq5Q: 'If a video fails, do I get my credits back?', faq5A: 'Yes — credits are only charged when a generation succeeds. If a video or image is not made, the credits are returned.',
      backHome: '← Back (Home)', backHome2: '← Back (Home)',
      loginTitle: 'Log in', loginSub: 'You need to log in first to open the Studio.',
      loginStep1: 'Google / Email', loginStep2: 'Email Code', loginStep3: 'Human Check',
      googleBtn: 'Continue with Google', googleNote: 'Log in directly with Google — no password.',
      googleNoteUnavailable: 'Google login is not available yet — log in with email.',
      orEmail: 'or log in with email', emailLabel: 'Email address',
      emailPlaceholder: 'your.email@gmail.com', emailHint: 'The code will be sent to this email.',
      referralLabel: 'Referral code (if someone gave you one)', referralPlaceholder: 'REF-XXXX',
      sendCodeBtn: 'Send code', codeSentText: 'A 6-digit code', codeSentText2: 'has been sent to',
      codeLabel: 'Verification Code', timeLeft: 'Time left:', codeAttempts: 'Only a limited number of attempts are allowed — try again if the code is wrong.',
      toStep3Btn: 'Next — Human Check', resendBtn: 'Resend code', changeEmailBtn: 'Change email',
      step3Text: 'Last step — prove that you are a human, not a robot.',
      humanNoticeTitle: 'Human check is not configured yet — the owner will add it soon.',
      humanNoticeText: 'You can still continue and complete your login.',
      verifyBtn: 'Complete login', backToCodeBtn: '← Back to the code',
      termsConsentEn: 'By logging in, you agree to our <a href="terms.html">Terms</a> and <a href="privacy.html">Privacy Policy</a>.',
      walletPillLabel: 'Wallet:', creditsWord: 'credits', creditsWord2: 'credits', logoutBtn: 'Log out',
      notifTitle: 'Notifications', closeBtn: 'Close', notifLoading: 'Loading notifications…',
      notifEmpty: 'No notifications yet.', notifLoadFail: 'Notifications could not be loaded — please try again.',
      tabVideo: 'Video Studio', tabImage: 'Image Studio', tabChat: 'Chat', tabGallery: 'Gallery', tabWallet: 'Wallet', tabReviews: 'Reviews',
      videoTitle: 'Video Studio', videoSub: 'Write a prompt, choose a model — your video will be ready.',
      promptLabel: 'Prompt', promptLabel2: 'Prompt', videoPromptPh: 'Example: A small child laughing and joking, colourful background…',
      modelLabel: 'Model', modelLabel2: 'Model', modelLabel3: 'Model',
      catalogLoading: 'Catalog is loading…', catalogLoading2: 'Catalog is loading…', catalogLoading3: 'Catalog is loading…',
      catalogFail: 'Catalog did not load — please try again.', catalogFail2: 'Catalog did not load — please try again.', catalogFail3: 'Catalog did not load — please try again.',
      catalogFailOpt: 'Catalog did not load', noModel: 'No model found',
      secondsLabel: 'Seconds', aspectLabel: 'Aspect Ratio', resolutionLabel: 'Resolution',
      costPickModel: 'Choose a model — the cost will appear here.', costPickModel2: 'Choose a model — the cost will appear here.',
      costEst: 'Estimated cost: ', costUnknown: 'unknown', costBalance: 'Your balance: ',
      lowCreditsWarn: ' — Not enough credits! You get 10 free credits on signup — buying is coming soon.',
      videoSubmitBtn: 'Make video', videoProgress: 'Your video is being made… please wait.',
      imageTitle: 'Image Studio', imageSub: 'Write a prompt, choose a model — your image will be ready.',
      imagePromptPh: 'Example: A beautiful sunset over the mountains, painting style…',
      sizeLabel: 'Size', imageSubmitBtn: 'Make image', imageProgress: 'Your image is being made… please wait.',
      chatTitle: 'Chat', chatSub: 'Choose a model and ask your question — the answer comes right here.',
      chatEmpty: 'No conversation yet — write your first message below.',
      chatInputPh: 'Write your message…', chatSendBtn: 'Send',
      galleryTitle: 'Gallery', gallerySub: 'All your videos and images are saved right here.',
      refreshBtn: 'Refresh', refreshBtn2: 'Refresh', galleryLoading: 'Loading gallery…',
      galleryEmptyTitle: 'Your Gallery is empty.',
      galleryEmptyText: 'Make your first creation in Video or Image Studio — it will appear here.',
      galleryLoadFailTitle: 'Gallery could not be loaded.', galleryLoadFailText: 'Press Refresh or log in again.',
      walletTitle: 'Wallet', walletBalanceLabel: 'Your balance',
      walletComingSoon: 'Buying is coming soon — payment is not available yet. You get 10 free welcome credits on signup.',
      promoTitle: 'Promo Code', promoPlaceholder: 'PROMO-CODE', applyBtn: 'Apply',
      promoEnterCode: 'Enter a promo code first.', promoSuccess: 'You got {n} bonus credits!',
      referralTitle: 'Referral — invite your friends', referralYourCode: 'Your referral code:',
      referralLinkLabel: 'Share link:', copyLinkBtn: 'Copy link', linkCopied: 'Link copied!',
      referralStats: '{referred} friends, {bonus} bonus credits',
      phoneTitle: 'SMS Alerts', phoneLabel: 'Mobile number for SMS alerts (optional)',
      phonePlaceholder: '03XX-XXXXXXX', saveBtn: 'Save',
      phoneSaved: 'Mobile number saved!', phoneEnter: 'Enter a mobile number.',
      orderHistoryTitle: 'Order History', ordersLoading: 'Loading orders…', ordersLoading2: 'Loading orders…',
      ordersEmpty: 'No orders yet.', ordersLoadFail: 'Orders could not be loaded — please try again.',
      walletTxTitle: 'Wallet Transactions', txLoading: 'Loading transactions…',
      txEmpty: 'No transactions yet.', walletLoadFail: 'Wallet could not be loaded — please try again.',
      reviewsAppTitle: 'Reviews', reviewsAppSub: 'Share your experience — first make a video or image in the Studio.',
      ratingLabel: 'Rating', reviewTextLabel: 'Your review (max 500 characters)',
      reviewTextPh: 'How did you like the Studio?…', reviewSubmitBtn: 'Submit review', allReviewsTitle: 'All reviews',
      reviewNeedCreation: 'First make a video or image in the Studio, then you can leave a review.',
      reviewSent: 'Review submitted — thank you!', reviewEnterText: 'Write your review first.',
      myReviewTitle: 'Your review',
      ownerTitle: 'Owner Area', ownerSub: 'For the owner only — enter your PIN.',
      ownerPinLabel: 'Owner PIN', ownerLoginBtn: 'Owner Login',
      ownerDashTitle: 'Owner Dashboard', ownerDashSub: 'Customers, orders and sales — at a glance.',
      ovCustomers: 'Customers', ovOrders: 'Orders', ovRevenue: 'Sales Revenue', ovCreditsSold: 'Credits Sold', ovPool: 'Pool Total',
      ownerOrdersTitle: 'Orders',
      footerTag: 'Video • Image • Chat — all in one place.',
      footPlans: 'Plans', footLogin: 'Login', footTerms: 'Terms', footRefund: 'Refund Policy', footPrivacy: 'Privacy Policy', footOwner: 'Owner',
      footerCopy: '© 2026 Shaheer Studio Online. All rights reserved.',
      errGeneric: 'Something went wrong — please try again.',
      sessionExpired: 'Your session expired — please log in again.',
      loginSuccess: 'Login successful — welcome!', logoutDone: 'Logged out.',
      codeResent: 'A new code has been sent.',
      codeExpired: 'The code expired — press “Resend code”.',
      emailInvalid: 'Enter a valid email address — e.g. your.email@gmail.com',
      codeSendFail: 'The code could not be sent — check your email and try again.',
      codeInvalid: 'Enter the 6-digit code correctly (go back to Step 2).',
      sessionGone: 'Your session expired — request a new code.',
      humanCheckFirst: 'Complete the human check first — tick the “I’m not a robot” box.',
      verifyFail: 'The code is wrong or expired — please try again.',
      googleFail: 'Google login failed — log in with email.',
      googleLinkFail: 'Google login link was not found.',
      googleUnavailable: 'Google login is not available yet — log in with email.',
      promptFirst: 'Write a prompt first.', modelFirst: 'Choose a model first — if the catalog did not load, try again.',
      videoFail: 'The video could not be made — try again. Credits are only charged for successful generations.',
      imageFail: 'The image could not be made — try again. Credits are only charged for successful generations.',
      messageFirst: 'Write a message first.', chatNoReply: 'No reply received — please try again.',
      requestFail: 'Request failed (HTTP {n})',
      humanLoadFailTitle: 'Human check did not load — check your internet and try again.',
      humanLoadFailText: 'You can still continue; if verification fails, try again.',
      codeEnter: 'Enter the 6-digit code — it was sent to your email.',
      typingText: 'Writing a reply…',
      videoReady: 'Your video is ready!', videoReadyGallery: 'Your video is ready — check the Gallery.',
      creditsCharged: '{n} credits charged.', galleryToo: 'It is also saved in your Gallery.',
      videoStillMaking: 'Your video is still being made — check the Gallery tab.',
      videoFailed: 'The video could not be made.', creditsRefunded: '{n} credits have been refunded.',
      creditsRefundedGeneric: 'Your credits have been refunded.', tryAgain: 'Please try again.',
      videoMaking: 'Your video is being made…', jobSubmitted: 'Your job has been submitted',
      imageProcessing: 'Your image is being processed', imageReady: 'Your image is ready!',
      imageRequestSent: 'Request sent — check the result in your Gallery.',
      downloadSoon: 'Download will be available soon',
      overviewFail: 'Overview could not be loaded — please try again.',
      adminOrdersEmpty: 'No orders yet.', adminOrdersFail: 'Orders could not be loaded — please try again.',
      pinFirst: 'Enter the PIN.', pinWrong: 'Wrong PIN — please try again.',
      ownerSessionGone: 'Session expired — enter the PIN again.',
      fulfilDone: 'Order fulfilled — the customer received the credits.', rejectDone: 'Order rejected.',
      actionFail: 'Action failed — please try again.',
      fulfilBtn: 'Fulfil — give credits', rejectBtn: 'Reject',
      welcomePrefix: 'Assalam-o-Alaikum, ', welcomeGuest: 'Guest',
      soundOff: '🔇 Sound: Off', soundOn: '🔊 Sound: On', soundBand: '🔇 Sound: Band theme',
      downloadLink: 'Download', videoType: 'Video', imageType: 'Image',
      starsLabel: 'stars'
    }
  };
  function t(key, vars) {
    var lang = state.lang || 'ur';
    var str = (I18N[lang] && I18N[lang][key] !== undefined) ? I18N[lang][key]
      : (I18N.ur[key] !== undefined ? I18N.ur[key] : key);
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        str = String(str).split('{' + k + '}').join(String(vars[k]));
      });
    }
    return str;
  }
  function setLang(lang, save) {
    if (lang !== 'en' && lang !== 'ur') lang = 'ur';
    state.lang = lang;
    if (save !== false) { try { localStorage.setItem(LS_LANG, lang); } catch (e) {} }
    document.documentElement.lang = lang;
    applyI18n();
  }
  function applyI18n() {
    var lang = state.lang || 'ur';
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (key === 'termsConsent') return; // handled below (contains links)
      el.textContent = t(key);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    var consent = document.querySelector('[data-i18n-html="termsConsent"]');
    if (consent) consent.innerHTML = lang === 'en' ? t('termsConsentEn') : t('termsConsentUr');
    // Footer policy links follow the current language.
    var suffix = lang === 'en' ? '' : '-ur';
    var ft = $('footTerms'); if (ft) ft.setAttribute('href', 'terms' + suffix + '.html');
    var fr = $('footRefund'); if (fr) fr.setAttribute('href', 'refund' + suffix + '.html');
    var fp = $('footPrivacy'); if (fp) fp.setAttribute('href', 'privacy' + suffix + '.html');
    // Language buttons.
    document.querySelectorAll('.lang-btn').forEach(function (b) {
      var on = b.getAttribute('data-lang') === lang;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    updateSoundUI();
    renderPlans();
    renderReviewsLanding();
    if (state.customer) {
      updateVideoCost();
      updateImageCost();
      if (!$('tab-gallery').hidden) loadGallery();
      if (!$('tab-wallet').hidden) loadWalletAndOrders();
    }
  }
  function setBilling(mode) {
    state.billing = (mode === 'monthly') ? 'monthly' : 'onetime';
    document.querySelectorAll('.billing-btn').forEach(function (b) {
      var on = b.getAttribute('data-billing') === state.billing;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderPlans();
  }

  /* ---------------- API ---------------- */
  function api(path, options) {
    options = options || {};
    var opts = {
      method: options.method || 'GET',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' }
    };
    if (options.body !== undefined) opts.body = JSON.stringify(options.body);
    return fetch(path, opts).then(function (res) {
      if (res.status === 401) {
        var e = new Error('unauthorized');
        e.status = 401;
        e.isAuth = true;
        throw e;
      }
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (ex) { data = null; }
        if (!res.ok) {
          var msg = (data && (data.error || data.message)) || t('requestFail', { n: res.status });
          var err = new Error(msg);
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }

  /* ---------------- Views ---------------- */
  var VIEWS = ['view-landing', 'view-login', 'view-app', 'view-owner'];
  function showView(id) {
    VIEWS.forEach(function (v) { var el = $(v); if (el) el.hidden = (v !== id); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function showLanding() { showView('view-landing'); }
  function showLogin() { showView('view-login'); }
  function showApp() { showView('view-app'); }
  function showOwner() {
    showView('view-owner');
    if (state.adminAuthed) { show($('ownerDash')); hide($('ownerPinWrap')); loadAdmin(); }
    else { show($('ownerPinWrap')); hide($('ownerDash')); }
  }

  /* ---------------- Theme + sound ---------------- */
  function applyTheme(name) {
    state.theme = name;
    try { localStorage.setItem(LS_THEME, name); } catch (e) {}
    document.body.classList.toggle('theme-band', name === 'band');
    var video = $('bgVideo');
    var src = $('bgVideoSource');
    if (name === 'band') {
      video.pause();
    } else {
      var want = THEME_VIDEOS[name] || THEME_VIDEOS.cars;
      if (src.getAttribute('src') !== want) {
        src.setAttribute('src', want);
        video.load();
      }
      video.muted = state.muted;
      video.volume = state.volume / 100;
      var p = video.play();
      if (p && p.catch) p.catch(function () { /* autoplay blocked until tap — fine */ });
    }
    document.querySelectorAll('.theme-btn').forEach(function (b) {
      var on = b.getAttribute('data-theme') === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var soundBtn = $('btnSound');
    var slider = $('volSlider');
    var band = name === 'band';
    soundBtn.disabled = band;
    slider.disabled = band;
    if (band) soundBtn.textContent = t('soundBand');
    else updateSoundUI();
  }

  function updateSoundUI() {
    var btn = $('btnSound');
    var pct = $('volPct');
    var slider = $('volSlider');
    if (state.theme === 'band') return;
    slider.value = String(state.volume);
    pct.textContent = state.volume + '%';
    if (state.muted || state.volume === 0) {
      btn.textContent = t('soundOff');
      btn.setAttribute('aria-pressed', 'false');
    } else {
      btn.textContent = t('soundOn');
      btn.setAttribute('aria-pressed', 'true');
    }
    var video = $('bgVideo');
    video.muted = state.muted || state.volume === 0;
    video.volume = state.volume / 100;
  }

  function setVolume(v, fromSlider) {
    v = Math.max(0, Math.min(100, Math.round(v)));
    if (v > 0) state.prevVolume = v;
    state.volume = v;
    state.muted = (v === 0);
    try { localStorage.setItem(LS_VOLUME, String(v)); } catch (e) {}
    updateSoundUI();
    if (!fromSlider) { /* slider synced in updateSoundUI */ }
  }

  function toggleSound() {
    if (state.theme === 'band') return;
    if (state.muted || state.volume === 0) {
      // First tap unmutes (browser autoplay rule).
      var restore = state.prevVolume > 0 ? state.prevVolume : 70;
      state.volume = restore;
      state.muted = false;
      try { localStorage.setItem(LS_VOLUME, String(restore)); } catch (e) {}
      var video = $('bgVideo');
      video.muted = false;
      video.volume = restore / 100;
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    } else {
      state.prevVolume = state.volume;
      state.muted = true;
    }
    updateSoundUI();
  }

  /* ---------------- Plans ---------------- */
  function plansFromConfig(cfg) {
    if (!cfg || !Array.isArray(cfg.plans) || !cfg.plans.length) return null;
    var out = [];
    cfg.plans.forEach(function (p) {
      var credits = pick(p, ['credits', 'credit']);
      var price = pick(p, ['price', 'priceUsd', 'usd', 'amount']);
      if (credits !== undefined && price !== undefined) {
        out.push({ credits: Number(credits), price: Number(price), tag: p.tag || '' });
      }
    });
    return out.length ? out : null;
  }

  function renderPlans() {
    var landing = $('planCards');
    if (!landing) return;
    var monthly = state.billing === 'monthly';
    var list = monthly ? (state.monthlyPlans || state.plans) : state.plans;
    landing.innerHTML = list.map(function (p) {
      var tag = p.tag ? '<span class="plan-tag">' + esc(p.tag) + '</span>' : '';
      var price = money(p.price) + (monthly ? t('planMonthlySuffix') : '');
      return '<div class="plan-card">' + tag +
        '<div class="plan-credits">' + fmt(p.credits) + ' <small>credits</small></div>' +
        '<div class="plan-price">' + price + '</div>' +
        '<p>' + esc(t('planDesc')) + '</p>' +
        '<button type="button" class="btn btn-primary btn-block" disabled>' + esc(t('planComingSoon')) + '</button>' +
        '</div>';
    }).join('');
    var note = $('plansNote');
    if (note) note.textContent = monthly ? t('monthlyNote') : t('plansNote');
  }

  /* ---------------- Config + pool (public) ---------------- */
  function loadConfig() {
    return api('/api/config').then(function (cfg) {
      state.config = cfg || {};
      var fromCfg = plansFromConfig(state.config);
      if (fromCfg) state.plans = fromCfg;
      if (state.config && Array.isArray(state.config.monthlyPlans) && state.config.monthlyPlans.length) {
        var mp = [];
        state.config.monthlyPlans.forEach(function (plan) {
          var credits = pick(plan, ['credits', 'credit']);
          var price = pick(plan, ['price', 'priceUsd', 'usd', 'amount']);
          if (credits !== undefined && price !== undefined) {
            mp.push({ credits: Number(credits), price: Number(price), tag: plan.tag || '' });
          }
        });
        if (mp.length) state.monthlyPlans = mp;
      }
      // WhatsApp support button — only when the server returns a number.
      var wa = $('waBtn');
      var num = (state.config && state.config.whatsappNumber) ? String(state.config.whatsappNumber).replace(/\D/g, '') : '';
      if (wa) {
        if (num) { wa.href = 'https://wa.me/' + num; wa.hidden = false; }
        else wa.hidden = true;
      }
      renderPlans();
      // Google button: hide when not enabled.
      var g = $('btnGoogle');
      var note = $('googleNote');
      if (state.config.googleEnabled === false) {
        hide(g);
        if (note) note.textContent = t('googleNoteUnavailable');
      } else {
        show(g);
      }
      return state.config;
    }).catch(function (err) {
      renderPlans(); // exact fallback plans still shown
      return null;
    });
  }

  function loadPool() {
    var total = $('poolTotal');
    var status = $('poolStatus');
    if (total) total.textContent = '—';
    if (status) status.textContent = t('poolLoading');
    api('/api/pool').then(function (data) {
      var t = pick(data, ['total', 'credits', 'poolTotal']);
      if (t === undefined || t === null) throw new Error('no total');
      if (total) total.textContent = fmt(t);
      if (status) status.textContent = pick(data, ['status']) ? String(pick(data, ['status'])) : t('poolLive');
    }).catch(function () {
      if (total) total.textContent = '—';
      if (status) status.textContent = t('poolUnavailable');
    });
  }

  /* ---------------- Login flow ---------------- */
  function setLoginStep(n) {
    [1, 2, 3].forEach(function (i) {
      var ind = $('indStep' + i);
      var panel = $('loginStep' + i);
      if (ind) {
        ind.classList.toggle('active', i === n);
        ind.classList.toggle('done', i < n);
      }
      if (panel) panel.hidden = (i !== n);
    });
  }

  function showErr(id, msg) {
    var el = $(id);
    if (!el) return;
    if (msg) { el.textContent = msg; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  }

  function startCountdown(seconds) {
    stopCountdown();
    state.codeExpiresAt = Date.now() + seconds * 1000;
    var tick = function () {
      var left = Math.max(0, Math.round((state.codeExpiresAt - Date.now()) / 1000));
      var mm = String(Math.floor(left / 60)).padStart(2, '0');
      var ss = String(left % 60).padStart(2, '0');
      var c = $('codeCountdown');
      if (c) c.textContent = mm + ':' + ss;
      if (left <= 0) {
        stopCountdown();
        showErr('loginError2', t('codeExpired'));
      }
    };
    tick();
    state.countdownTimer = setInterval(tick, 1000);
  }
  function stopCountdown() {
    if (state.countdownTimer) { clearInterval(state.countdownTimer); state.countdownTimer = null; }
  }

  function sendCode(email, isResend) {
    showErr('loginError1', null);
    showErr('loginError2', null);
    var btn = isResend ? $('btnResend') : $('btnSendCode');
    if (btn) btn.disabled = true;
    return api('/api/auth/start', { method: 'POST', body: { email: email } })
      .then(function (data) {
        state.challengeId = pick(data, ['challengeId', 'challenge_id', 'id']) || state.challengeId;
        state.loginEmail = email;
        var secs = Number(pick(data, ['expiresInSec', 'expiresInSeconds', 'expiresIn'])) || 600;
        var sentTo = $('codeSentTo');
        if (sentTo) sentTo.textContent = email;
        startCountdown(secs);
        setLoginStep(2);
        if (isResend) toast(t('codeResent'));
      })
      .catch(function (err) {
        showErr(isResend ? 'loginError2' : 'loginError1', errMsg(err, t('codeSendFail')));
      })
      .finally(function () { if (btn) btn.disabled = false; });
  }

  function googleLogin() {
    var btn = $('btnGoogle');
    if (btn) btn.disabled = true;
    api('/api/auth/google/start').then(function (data) {
      var url = pick(data, ['url', 'authUrl', 'redirectUrl']);
      if (!url) throw new Error(t('googleLinkFail'));
      window.location.href = url;
    }).catch(function (err) {
      toast(errMsg(err, t('googleUnavailable')));
      if (btn) btn.disabled = false;
    });
  }

  /* reCAPTCHA: load ONLY when config returns a site key. */
  function ensureRecaptcha() {
    var key = state.config && (state.config.recaptchaSiteKey || state.config.recaptcha_site_key);
    var box = $('recaptchaBox');
    var notice = $('humanNotice');
    if (!key) {
      if (box) box.innerHTML = '';
      show(notice);
      return;
    }
    hide(notice);
    if (window.grecaptcha && state.recaptchaReady) { renderRecaptchaWidget(key); return; }
    if (state.recaptchaLoading) return;
    state.recaptchaLoading = true;
    window.__ssoRecaptchaOnload = function () {
      state.recaptchaReady = true;
      state.recaptchaLoading = false;
      renderRecaptchaWidget(key);
    };
    var s = document.createElement('script');
    s.src = 'https://www.google.com/recaptcha/api.js?onload=__ssoRecaptchaOnload&render=explicit';
    s.async = true;
    s.defer = true;
    s.onerror = function () {
      state.recaptchaLoading = false;
      state.recaptchaFailed = true; // script nahi load hua — login block nahi hona chahiye
      if (box) box.innerHTML = '';
      var n = $('humanNotice');
      if (n) { n.innerHTML = '<strong>' + esc(t('humanLoadFailTitle')) + '</strong><p>' + esc(t('humanLoadFailText')) + '</p>'; show(n); }
    };
    document.head.appendChild(s);
  }

  function renderRecaptchaWidget(key) {
    var box = $('recaptchaBox');
    if (!box || !window.grecaptcha) return;
    try {
      if (state.recaptchaWidgetId === null) {
        state.recaptchaWidgetId = window.grecaptcha.render(box, { sitekey: key });
      } else {
        window.grecaptcha.reset(state.recaptchaWidgetId);
      }
    } catch (e) {
      state.recaptchaFailed = true;
      box.innerHTML = '';
      show($('humanNotice'));
    }
  }

  function verifyLogin() {
    showErr('loginError3', null);
    var code = ($('loginCode').value || '').trim();
    if (!/^\d{6}$/.test(code)) {
      showErr('loginError3', t('codeInvalid'));
      return;
    }
    if (!state.challengeId) {
      showErr('loginError3', t('sessionGone'));
      return;
    }
    var key = state.config && (state.config.recaptchaSiteKey || state.config.recaptcha_site_key);
    var token = null;
    if (key && !state.recaptchaFailed) {
      if (window.grecaptcha && state.recaptchaWidgetId !== null) {
        try { token = window.grecaptcha.getResponse(state.recaptchaWidgetId); } catch (e) { token = null; }
      }
      if (!token) {
        showErr('loginError3', t('humanCheckFirst'));
        return;
      }
    }
    var btn = $('btnVerify');
    if (btn) btn.disabled = true;
    var body = { challengeId: state.challengeId, code: code };
    if (token) body.recaptchaToken = token;
    var ref = state.referralCode || ($('referralInput') ? ($('referralInput').value || '').trim() : '');
    if (ref) {
      body.referralCode = ref;
      state.referralCode = ref;
      try { localStorage.setItem(LS_REF, ref); } catch (e) {}
    }
    api('/api/auth/verify', { method: 'POST', body: body })
      .then(function (data) {
        var cust = pick(data, ['customer', 'user']);
        var bal = pick(data, ['walletBalance', 'balance']);
        if (cust) state.customer = cust;
        if (bal !== undefined) state.walletBalance = Number(bal);
        stopCountdown();
        if (window.grecaptcha && state.recaptchaWidgetId !== null) {
          try { window.grecaptcha.reset(state.recaptchaWidgetId); } catch (e) {}
        }
        toast(t('loginSuccess'));
        enterApp();
      })
      .catch(function (err) {
        showErr('loginError3', errMsg(err, t('verifyFail')));
      })
      .finally(function () { if (btn) btn.disabled = false; });
  }

  function checkSession() {
    return api('/api/auth/me').then(function (data) {
      var cust = pick(data, ['customer', 'user']);
      var bal = pick(data, ['walletBalance', 'balance']);
      if (!cust && !data) return false;
      state.customer = cust || data;
      if (bal !== undefined) state.walletBalance = Number(bal);
      return true;
    }).catch(function () { return false; });
  }

  function enterApp() {
    showApp();
    var name = (state.customer && (state.customer.name || state.customer.email)) || t('welcomeGuest');
    var w = $('welcomeName');
    if (w) w.textContent = t('welcomePrefix') + name + '!';
    var em = $('welcomeEmail');
    if (em) em.textContent = (state.customer && state.customer.email) || '';
    updateWalletUI();
    loadCatalog();
    loadGallery();
    loadWalletAndOrders();
    loadReferral();
    refreshNotifCount();
    switchTab('video');
  }

  function doLogout() {
    api('/api/auth/logout', { method: 'POST', body: {} }).catch(function () {});
    state.customer = null;
    state.walletBalance = null;
    state.chatHistory = [];
    var log = $('chatLog');
    if (log) log.innerHTML = '<div class="chat-empty">' + esc(t('chatEmpty')) + '</div>';
    showLanding();
    toast(t('logoutDone'));
  }

  /* ---------------- Catalog + studio ---------------- */
  function modelCredits(m) {
    var c = pick(m, ['credits', 'price', 'cost', 'creditCost', 'creditsPerVideo', 'creditsPerImage']);
    return (c === undefined || c === null) ? null : Number(c);
  }
  function modelName(m) { return pick(m, ['name', 'label', 'title']) || pick(m, ['id']) || 'Model'; }
  function modelId(m) { return pick(m, ['id', 'model', 'modelId']) || ''; }

  /* Video pricing is per (model, resolution, seconds): the same model id
     costs different credits at 480p vs 720p, so the cost box must use the
     model's resolutions map — never the flat `credits` baseline (that is
     only the cheapest duration at 480p, for the dropdown label). */
  var VIDEO_RES_ORDER = ['360p', '480p', '540p', '576p', '720p', '768p', '1080p', '2k', '4k'];
  function pickVideoResolution(m, wanted) {
    var res = (m && m.resolutions) || null;
    if (!res) return wanted || null;
    if (wanted && res[wanted]) return wanted;
    if (res['480p']) return '480p';
    for (var i = 0; i < VIDEO_RES_ORDER.length; i++) if (res[VIDEO_RES_ORDER[i]]) return VIDEO_RES_ORDER[i];
    var keys = Object.keys(res);
    return keys.length ? keys[0] : null;
  }
  function priceAtDuration(durations, seconds) {
    if (!durations || !durations.length) return null;
    var secs = Number(seconds);
    for (var i = 0; i < durations.length; i++) if (durations[i].seconds === secs) return durations[i].credits;
    for (var j = 0; j < durations.length; j++) if (durations[j].seconds > secs) return durations[j].credits;
    return durations[durations.length - 1].credits;
  }
  function videoCostFor(m, seconds, resolution) {
    if (!m) return null;
    if (m.resolutions) {
      var res = pickVideoResolution(m, resolution);
      if (!res) return null;
      return priceAtDuration(m.resolutions[res], seconds);
    }
    if (m.durations) return priceAtDuration(m.durations, seconds);
    return modelCredits(m);
  }
  // Only offer resolutions the selected model actually provides; keep the
  // current choice when still offered, else fall back to 480p / first.
  function syncVideoResChips(m) {
    var c = $('videoRes');
    if (!c || !m || !m.resolutions) return;
    if (state._videoResModelId === modelId(m)) return;
    state._videoResModelId = modelId(m);
    var avail = VIDEO_RES_ORDER.filter(function (r) { return m.resolutions[r]; });
    Object.keys(m.resolutions).forEach(function (r) { if (avail.indexOf(r) === -1) avail.push(r); });
    if (!avail.length) return;
    var keep = avail.indexOf(state.videoSel.resolution) !== -1 ? state.videoSel.resolution : pickVideoResolution(m, '480p');
    state.videoSel.resolution = keep;
    c.innerHTML = avail.map(function (r) {
      return '<button type="button" class="chip' + (r === keep ? ' active' : '') + '" data-val="' + esc(r) + '">' + esc(r) + '</button>';
    }).join('');
  }

  function fillSelect(selectEl, models, emptyMsg) {
    if (!selectEl) return;
    if (!models || !models.length) {
      selectEl.innerHTML = '<option value="">' + esc(emptyMsg || t('noModel')) + '</option>';
      return;
    }
    selectEl.innerHTML = models.map(function (m) {
      var c = modelCredits(m);
      var label = modelName(m) + (c !== null ? ' — ' + c + ' credits' : '');
      return '<option value="' + esc(modelId(m)) + '">' + esc(label) + '</option>';
    }).join('');
  }

  function loadCatalog() {
    api('/api/catalog').then(function (data) {
      state.catalog = data || {};
      fillSelect($('videoModel'), asArray(state.catalog.video, ['video', 'videos', 'models']), t('catalogFailOpt'));
      fillSelect($('imageModel'), asArray(state.catalog.image, ['image', 'images', 'models']), t('catalogFailOpt'));
      fillSelect($('chatModel'), asArray(state.catalog.chat, ['chat', 'chats', 'models']), t('catalogFailOpt'));
      hide($('videoCatalogNote')); hide($('imageCatalogNote')); hide($('chatCatalogNote'));
      updateVideoCost(); updateImageCost();
    }).catch(function () {
      fillSelect($('videoModel'), [], t('catalogFailOpt'));
      fillSelect($('imageModel'), [], t('catalogFailOpt'));
      fillSelect($('chatModel'), [], t('catalogFailOpt'));
      show($('videoCatalogNote')); show($('imageCatalogNote')); show($('chatCatalogNote'));
    });
  }

  function selectedModel(listKey, selectEl) {
    var list = asArray(state.catalog && state.catalog[listKey], [listKey, 'models']);
    var id = selectEl ? selectEl.value : '';
    if (!id) return null;
    for (var i = 0; i < list.length; i++) if (String(modelId(list[i])) === String(id)) return list[i];
    return null;
  }

  function updateVideoCost() {
    var box = $('videoCost');
    if (!box) return;
    var m = selectedModel('video', $('videoModel'));
    if (!m) { box.textContent = t('costPickModel'); return; }
    syncVideoResChips(m);
    var c = videoCostFor(m, state.videoSel.seconds, state.videoSel.resolution);
    var bal = state.walletBalance;
    var low = (c !== null && bal !== null && bal !== undefined && bal < c);
    var txt = t('costEst') + (c !== null ? c + ' ' + t('creditsWord') : t('costUnknown')) +
      ' • ' + state.videoSel.seconds + ' sec • ' + state.videoSel.aspect + ' • ' + state.videoSel.resolution;
    if (bal !== null && bal !== undefined) txt += ' • ' + t('costBalance') + fmt(bal) + ' ' + t('creditsWord');
    box.textContent = txt;
    if (low) {
      var warn = document.createElement('span');
      warn.className = 'low';
      warn.textContent = t('lowCreditsWarn');
      box.appendChild(warn);
    }
    var submit = $('videoSubmit');
    if (submit) submit.disabled = low;
  }

  function updateImageCost() {
    var box = $('imageCost');
    if (!box) return;
    var m = selectedModel('image', $('imageModel'));
    if (!m) { box.textContent = t('costPickModel2'); return; }
    var c = modelCredits(m);
    var bal = state.walletBalance;
    var txt = t('costEst') + (c !== null ? c + ' ' + t('creditsWord') : t('costUnknown')) + ' • Size: ' + state.imageSize;
    if (bal !== null && bal !== undefined) txt += ' • ' + t('costBalance') + fmt(bal) + ' ' + t('creditsWord');
    if (c !== null && bal !== null && bal !== undefined && bal < c) txt += t('lowCreditsWarn');
    box.textContent = txt;
    var submit = $('imageSubmit');
    if (submit) submit.disabled = !!(c !== null && bal !== null && bal !== undefined && bal < c);
  }

  function findResultUrl(r) {
    if (!r) return null;
    var direct = pick(r, ['videoUrl', 'imageUrl', 'url', 'downloadUrl', 'resultUrl', 'mediaUrl', 'fileUrl', 'outputUrl', 'link']);
    if (direct) return direct;
    var nested = pick(r, ['creation', 'result', 'data', 'item']);
    if (nested && typeof nested === 'object') return findResultUrl(nested);
    if (Array.isArray(r.results) && r.results.length) return findResultUrl(r.results[0]);
    if (Array.isArray(r.outputs) && r.outputs.length) return findResultUrl(r.outputs[0]);
    return null;
  }
  function findStatus(r) {
    if (!r) return '';
    var s = pick(r, ['status', 'state']);
    if (s) return String(s).toLowerCase();
    var nested = pick(r, ['creation', 'result', 'data']);
    if (nested && typeof nested === 'object') return findStatus(nested);
    return '';
  }
  function findCost(r) {
    if (!r) return null;
    var c = pick(r, ['cost', 'creditsCharged', 'charged', 'creditsUsed', 'credits', 'price']);
    if (c !== undefined && c !== null) return Number(c);
    var nested = pick(r, ['creation', 'result', 'data']);
    if (nested && typeof nested === 'object') return findCost(nested);
    return null;
  }

  function videoDownloadUrl(creation) {
    if (!creation) return null;
    var dl = pick(creation, ['downloadUrl']);
    if (dl) return dl;
    var id = pick(creation, ['id']);
    if (id) return '/api/creations/' + encodeURIComponent(id) + '/download';
    return null;
  }

  function showVideoResult(box, creation, cost) {
    // The result video plays/downloads through OUR proxy (/api/creations/:id/download)
    // — the raw gateway URL is never shown to the customer.
    var url = videoDownloadUrl(creation) || findResultUrl(creation);
    if (!url) {
      box.innerHTML = '<p class="result-meta">' + esc(t('videoReadyGallery')) + '</p>';
      show(box);
      return;
    }
    box.innerHTML = '<video src="' + esc(url) + '" controls playsinline preload="metadata"></video>' +
      '<p class="result-meta"><strong>' + esc(t('videoReady')) + '</strong>' +
      (cost !== null && cost !== undefined ? ' ' + esc(t('creditsCharged', { n: cost })) : '') +
      ' <a href="' + esc(url) + '" download>' + esc(t('downloadLink')) + '</a> • ' + esc(t('galleryToo')) + '</p>';
    show(box);
  }

  // After a video submit returns 'processing', poll the creation every 5s
  // until it is completed or failed (max ~10 min), then show the result.
  var videoPollTimer = null;
  function pollVideoCreation(id, cost, box) {
    if (!id) return;
    if (videoPollTimer) clearInterval(videoPollTimer);
    var tries = 0;
    videoPollTimer = setInterval(function () {
      tries += 1;
      if (tries > 120) {
        clearInterval(videoPollTimer);
        videoPollTimer = null;
        box.innerHTML = '<p class="result-meta">' + esc(t('videoStillMaking')) + '</p>';
        show(box);
        return;
      }
      api('/api/creations/' + encodeURIComponent(id)).then(function (data) {
        var creation = pick(data, ['creation']) || data || {};
        var status = String(pick(creation, ['status']) || '').toLowerCase();
        if (status === 'completed' || status === 'succeeded') {
          clearInterval(videoPollTimer);
          videoPollTimer = null;
          showVideoResult(box, creation, cost);
          refreshBalance();
          loadGallery();
        } else if (status === 'failed' || status === 'error') {
          clearInterval(videoPollTimer);
          videoPollTimer = null;
          box.innerHTML = '<p class="result-meta"><strong>' + esc(t('videoFailed')) + '</strong> ' +
            (cost !== null && cost !== undefined ? esc(t('creditsRefunded', { n: cost })) : esc(t('creditsRefundedGeneric'))) +
            ' ' + esc(t('tryAgain')) + '</p>';
          show(box);
          refreshBalance();
          loadGallery();
        }
        // else still processing — keep waiting
      }).catch(function () { /* transient error — keep polling */ });
    }, 5000);
  }

  function submitVideo() {
    showErr('videoError', null);
    var prompt = ($('videoPrompt').value || '').trim();
    var model = $('videoModel').value;
    if (!prompt) { showErr('videoError', t('promptFirst')); return; }
    if (!model) { showErr('videoError', t('modelFirst')); return; }
    var btn = $('videoSubmit');
    btn.disabled = true;
    show($('videoProgress'));
    hide($('videoResult'));
    api('/api/studio/video', {
      method: 'POST',
      body: { model: model, prompt: prompt, seconds: state.videoSel.seconds, aspectRatio: state.videoSel.aspect, resolution: state.videoSel.resolution }
    }).then(function (data) {
      var creation = pick(data, ['creation']) || data || {};
      var id = pick(creation, ['id']);
      var status = String(pick(creation, ['status']) || findStatus(data) || '').toLowerCase();
      var cost = findCost(data);
      if (cost === null || cost === undefined) cost = pick(creation, ['costCredits', 'cost_credits']);
      var box = $('videoResult');
      if (status === 'completed' || status === 'succeeded') {
        showVideoResult(box, creation, cost);
      } else if (status === 'failed' || status === 'error') {
        throw new Error((data && (data.error || data.message)) || t('videoFail'));
      } else {
        // processing — job submit ho gaya, poll karte hain jab tak tayyar na ho
        box.innerHTML = '<p class="result-meta"><strong>' + esc(t('videoMaking')) + '</strong> ' + esc(t('jobSubmitted')) +
          (cost !== null && cost !== undefined ? ', ' + esc(t('creditsCharged', { n: cost })) : '.') +
          '</p>';
        show(box);
        pollVideoCreation(id, cost, box);
      }
      refreshBalance();
      refreshNotifCount();
      loadGallery();
    }).catch(function (err) {
      if (err && err.isAuth) { showLogin(); toast(t('sessionExpired')); return; }
      showErr('videoError', errMsg(err, t('videoFail')));
    }).finally(function () {
      hide($('videoProgress'));
      btn.disabled = false;
      updateVideoCost();
    });
  }

  function submitImage() {
    showErr('imageError', null);
    var prompt = ($('imagePrompt').value || '').trim();
    var model = $('imageModel').value;
    if (!prompt) { showErr('imageError', t('promptFirst')); return; }
    if (!model) { showErr('imageError', t('modelFirst')); return; }
    var btn = $('imageSubmit');
    btn.disabled = true;
    show($('imageProgress'));
    hide($('imageResult'));
    api('/api/studio/image', {
      method: 'POST',
      body: { model: model, prompt: prompt, size: state.imageSize }
    }).then(function (data) {
      // Image result shows the returned URL directly; the download link
      // goes through our proxy (/api/creations/:id/download).
      var creation = pick(data, ['creation']) || data || {};
      var url = pick(creation, ['resultUrl', 'result_url']) || findResultUrl(data);
      var dl = pick(creation, ['downloadUrl']) || url;
      var status = findStatus(data);
      var cost = findCost(data);
      var box = $('imageResult');
      if (status === 'processing' || status === 'pending' || status === 'queued') {
        box.innerHTML = '<p class="result-meta"><strong>' + esc(t('imageProcessing')) + '</strong></p>';
      } else if (url) {
        box.innerHTML = '<img src="' + esc(url) + '" alt="Generated image">' +
          '<p class="result-meta"><strong>' + esc(t('imageReady')) + '</strong>' +
          (cost !== null ? ' ' + esc(t('creditsCharged', { n: cost })) : '') +
          ' <a href="' + esc(dl) + '" download>' + esc(t('downloadLink')) + '</a> • ' + esc(t('galleryToo')) + '</p>';
      } else if (status === 'failed' || status === 'error') {
        throw new Error((data && (data.error || data.message)) || t('imageFail'));
      } else {
        box.innerHTML = '<p class="result-meta">' + esc(t('imageRequestSent')) + '</p>';
      }
      show(box);
      refreshBalance();
      refreshNotifCount();
      loadGallery();
    }).catch(function (err) {
      if (err && err.isAuth) { showLogin(); toast(t('sessionExpired')); return; }
      showErr('imageError', errMsg(err, t('imageFail')));
    }).finally(function () {
      hide($('imageProgress'));
      btn.disabled = false;
      updateImageCost();
    });
  }

  /* ---------------- Chat ---------------- */
  function chatReplyText(r) {
    if (!r) return null;
    var t = pick(r, ['reply', 'message', 'content', 'text', 'answer', 'response']);
    if (typeof t === 'string' && t) return t;
    if (t && typeof t === 'object') {
      var inner = pick(t, ['content', 'text']);
      if (typeof inner === 'string' && inner) return inner;
    }
    if (Array.isArray(r.choices) && r.choices.length) {
      var c0 = r.choices[0];
      if (typeof c0 === 'string') return c0;
      if (c0 && c0.message && c0.message.content) return c0.message.content;
      if (c0 && c0.text) return c0.text;
    }
    var nested = pick(r, ['data', 'result']);
    if (nested && typeof nested === 'object') return chatReplyText(nested);
    return null;
  }

  function renderChat() {
    var log = $('chatLog');
    if (!log) return;
    if (!state.chatHistory.length) {
      log.innerHTML = '<div class="chat-empty">' + esc(t('chatEmpty')) + '</div>';
      return;
    }
    log.innerHTML = state.chatHistory.map(function (m) {
      var cls = m.role === 'user' ? 'user' : 'assistant';
      return '<div class="chat-msg ' + cls + '">' + esc(m.content) + '</div>';
    }).join('');
    log.scrollTop = log.scrollHeight;
  }

  function sendChat() {
    showErr('chatError', null);
    var input = $('chatInput');
    var text = (input.value || '').trim();
    var model = $('chatModel').value;
    if (!text) { showErr('chatError', t('messageFirst')); return; }
    if (!model) { showErr('chatError', t('modelFirst')); return; }
    if (state.chatBusy) return;
    state.chatBusy = true;
    state.chatHistory.push({ role: 'user', content: text });
    input.value = '';
    renderChat();
    var log = $('chatLog');
    var typing = document.createElement('div');
    typing.className = 'chat-msg assistant typing';
    typing.textContent = t('typingText');
    log.appendChild(typing);
    log.scrollTop = log.scrollHeight;
    var btn = $('chatSend');
    btn.disabled = true;
    api('/api/studio/chat', {
      method: 'POST',
      body: { model: model, messages: state.chatHistory.filter(function (m) { return m.role === 'user' || m.role === 'assistant'; }) }
    }).then(function (data) {
      var reply = chatReplyText(data);
      if (typing.parentNode) typing.parentNode.removeChild(typing);
      if (reply) {
        state.chatHistory.push({ role: 'assistant', content: reply });
      } else {
        state.chatHistory.push({ role: 'assistant', content: t('chatNoReply') });
      }
      renderChat();
      refreshBalance();
    }).catch(function (err) {
      if (typing.parentNode) typing.parentNode.removeChild(typing);
      if (err && err.isAuth) { showLogin(); toast(t('sessionExpired')); return; }
      state.chatHistory.push({ role: 'assistant', content: t('chatNoReply') + ' ' + errMsg(err, t('tryAgain')) });
      renderChat();
    }).finally(function () {
      state.chatBusy = false;
      btn.disabled = false;
    });
  }

  /* ---------------- Gallery ---------------- */
  function loadGallery() {
    var list = $('galleryList');
    if (!list) return;
    api('/api/gallery').then(function (data) {
      var items = asArray(data, ['creations', 'items', 'gallery', 'results']);
      if (!items.length) {
        list.innerHTML = '<div class="empty-state"><p><strong>' + esc(t('galleryEmptyTitle')) + '</strong></p><p>' + esc(t('galleryEmptyText')) + '</p></div>';
        return;
      }
      list.innerHTML = items.map(function (it) {
        var type = String(pick(it, ['type', 'kind']) || '').toLowerCase();
        var id = pick(it, ['id']);
        // Direct result URL (images display it directly). Video media and
        // ALL download links use our proxy — never a raw gateway URL.
        var directUrl = pick(it, ['resultUrl', 'result_url']) || findResultUrl(it) || pick(it, ['src']);
        var dlUrl = pick(it, ['downloadUrl']) ||
          (id && directUrl ? '/api/creations/' + encodeURIComponent(id) + '/download' : null);
        var url = (type === 'image') ? directUrl : (dlUrl || directUrl);
        var status = String(pick(it, ['status', 'state']) || 'completed').toLowerCase();
        var prompt = pick(it, ['prompt', 'title', 'description']) || '';
        var credits = pick(it, ['costCredits', 'cost_credits', 'credits', 'cost', 'creditsCharged']);
        var created = pick(it, ['createdAt', 'created_at', 'date']);
        var dateStr = created ? new Date(created).toLocaleString() : '';
        var media = '';
        if (url) {
          if (type === 'image' || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)) media = '<img src="' + esc(url) + '" alt="Creation" loading="lazy">';
          else media = '<video src="' + esc(url) + '" controls playsinline preload="metadata"></video>';
        } else {
          media = '<div class="g-thumb">' + (type === 'image' ? '🖼️ ' + esc(t('imageType')) : '🎬 ' + esc(t('videoType'))) + '</div>';
        }
        var dl = dlUrl ? '<a href="' + esc(dlUrl) + '" download>' + esc(t('downloadBtn')) + '</a>' : (url ? '<a href="' + esc(url) + '" download target="_blank" rel="noopener">' + esc(t('downloadBtn')) + '</a>' : '<span class="muted">' + esc(t('downloadSoon')) + '</span>');
        return '<article class="g-item">' + media + '<div class="g-body">' +
          '<p><span class="badge ' + esc(status) + '">' + esc(status) + '</span> ' + (type ? '<span class="g-meta">' + esc(type) + '</span>' : '') + '</p>' +
          (prompt ? '<p class="g-prompt">' + esc(prompt) + '</p>' : '') +
          '<p class="g-meta">' + (credits !== undefined && credits !== null ? fmt(credits) + ' credits • ' : '') + esc(dateStr) + '</p>' +
          '<p>' + dl + '</p></div></article>';
      }).join('');
    }).catch(function (err) {
      if (err && err.isAuth) { showLogin(); return; }
      list.innerHTML = '<div class="empty-state"><p><strong>' + esc(t('galleryLoadFailTitle')) + '</strong></p><p>' + esc(t('galleryLoadFailText')) + '</p></div>';
    });
  }

  /* ---------------- Wallet + orders ---------------- */
  function updateWalletUI() {
    var pill = $('walletBalancePill');
    if (pill) pill.textContent = fmt(state.walletBalance);
    var big = $('walletBalanceBig');
    if (big) big.textContent = fmt(state.walletBalance);
  }

  function refreshBalance() {
    return api('/api/wallet').then(function (data) {
      var bal = pick(data, ['balance', 'walletBalance', 'credits']);
      if (bal !== undefined && bal !== null) state.walletBalance = Number(bal);
      updateWalletUI();
      updateVideoCost();
      updateImageCost();
      return data;
    }).catch(function () { return null; });
  }

  /* ---------------- Tabs ---------------- */
  function switchTab(name) {
    document.querySelectorAll('.tab-btn').forEach(function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['video', 'image', 'chat', 'gallery', 'wallet', 'reviews'].forEach(function (t) {
      var p = $('tab-' + t);
      if (p) p.hidden = (t !== name);
    });
    if (name === 'gallery') loadGallery();
    if (name === 'wallet') { loadWalletAndOrders(); loadReferral(); }
    if (name === 'reviews') { loadReviewsApp(); refreshNotifCount(); }
  }

  /* ---------------- Owner / admin ---------------- */
  function loadAdmin() {
    api('/api/admin/overview').then(function (data) {
      var d = data || {};
      var set = function (id, v) { var el = $(id); if (el) el.textContent = (v === undefined || v === null) ? '—' : v; };
      set('ovCustomers', fmt(pick(d, ['customers', 'totalCustomers', 'customerCount'])));
      set('ovOrders', fmt(pick(d, ['orders', 'totalOrders', 'orderCount'])));
      var rev = pick(d, ['revenue', 'salesRevenue', 'sales', 'totalRevenue']);
      set('ovRevenue', rev === undefined || rev === null ? '—' : money(rev));
      set('ovCreditsSold', fmt(pick(d, ['creditsSold', 'totalCreditsSold', 'soldCredits'])));
      var pool = pick(d, ['poolTotal', 'pool', 'total', 'credits']);
      if (typeof pool === 'object') pool = pick(pool, ['total', 'credits']);
      set('ovPool', fmt(pool));
    }).catch(function (err) {
      if (err && err.isAuth) { state.adminAuthed = false; show($('ownerPinWrap')); hide($('ownerDash')); showErr('ownerError', t('ownerSessionGone')); return; }
      toast(t('overviewFail'));
    });
    api('/api/admin/orders').then(function (data) {
      var orders = asArray(data, ['orders', 'items']);
      var el = $('adminOrders');
      if (!el) return;
      if (!orders.length) { el.innerHTML = '<p class="muted">' + esc(t('adminOrdersEmpty')) + '</p>'; return; }
      el.innerHTML = orders.map(function (o) {
        var id = pick(o, ['id', 'orderId']);
        var credits = pick(o, ['credits', 'credit']);
        var price = pick(o, ['price', 'priceUsd', 'amount']);
        var status = String(pick(o, ['status', 'state']) || 'pending');
        var who = pick(o, ['customerEmail', 'email', 'customerName', 'name']) || 'Customer';
        var method = pick(o, ['paymentMethod', 'method']) || '';
        var created = pick(o, ['createdAt', 'created_at', 'date']);
        var pending = status.toLowerCase() === 'pending';
        return '<div class="admin-order"><div class="ao-head"><span>' + esc(String(who)) + ' — ' + fmt(credits) + ' credits (' + money(price) + ')</span>' +
          '<span class="badge ' + esc(status.toLowerCase()) + '">' + esc(status) + '</span></div>' +
          '<p>' + esc(method) + (created ? ' • ' + esc(new Date(created).toLocaleString()) : '') + (id ? ' • ' + esc(String(id)) : '') + '</p>' +
          (pending ? '<div class="ao-actions">' +
            '<button type="button" class="btn btn-sm btn-fulfil" data-admin-act="fulfil" data-id="' + esc(String(id)) + '">' + esc(t('fulfilBtn')) + '</button>' +
            '<button type="button" class="btn btn-sm btn-reject" data-admin-act="reject" data-id="' + esc(String(id)) + '">' + esc(t('rejectBtn')) + '</button></div>' : '') +
          '</div>';
      }).join('');
    }).catch(function (err) {
      if (err && err.isAuth) { state.adminAuthed = false; show($('ownerPinWrap')); hide($('ownerDash')); return; }
      var el = $('adminOrders');
      if (el) el.innerHTML = '<p class="muted">' + esc(t('adminOrdersFail')) + '</p>';
    });
  }

  function adminLogin() {
    showErr('ownerError', null);
    var pin = ($('ownerPin').value || '').trim();
    if (!pin) { showErr('ownerError', t('pinFirst')); return; }
    var btn = $('btnOwnerLogin');
    btn.disabled = true;
    api('/api/admin/login', { method: 'POST', body: { pin: pin } })
      .then(function () {
        state.adminAuthed = true;
        $('ownerPin').value = '';
        hide($('ownerPinWrap'));
        show($('ownerDash'));
        loadAdmin();
      })
      .catch(function (err) {
        showErr('ownerError', errMsg(err, t('pinWrong')));
      })
      .finally(function () { btn.disabled = false; });
  }

  function adminOrderAction(id, act) {
    if (!id) return;
    api('/api/admin/orders/' + encodeURIComponent(id) + '/' + act, { method: 'POST', body: {} })
      .then(function () {
        toast(act === 'fulfil' ? t('fulfilDone') : t('rejectDone'));
        loadAdmin();
      })
      .catch(function (err) {
        toast(errMsg(err, t('actionFail')));
      });
  }


  /* ---------------- Reviews (public + in-app) ---------------- */
  function reviewStars(rating) {
    var n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    var out = '';
    for (var i = 0; i < 5; i++) out += (i < n) ? '★' : '☆';
    return out;
  }
  function renderReviewsList(el, reviews) {
    if (!el) return;
    if (!reviews || !reviews.length) {
      el.innerHTML = '<div class="empty-state"><p><strong>' + esc(t('reviewsEmpty')) + '</strong></p></div>';
      return;
    }
    el.innerHTML = reviews.map(function (r) {
      var name = pick(r, ['name', 'customerName']) || 'Customer';
      var rating = pick(r, ['rating', 'stars']);
      var text = pick(r, ['text', 'comment', 'review']) || '';
      var created = pick(r, ['createdAt', 'created_at', 'date']);
      return '<article class="review-item"><div class="review-head"><span>' + esc(String(name)) + '</span>' +
        '<span class="review-stars" aria-label="' + esc(String(rating || '')) + ' ' + esc(t('starsLabel')) + '">' + esc(reviewStars(rating)) + '</span></div>' +
        (text ? '<p>' + esc(String(text)) + '</p>' : '') +
        (created ? '<p class="review-date">' + esc(new Date(created).toLocaleDateString()) + '</p>' : '') +
        '</article>';
    }).join('');
  }
  function renderReviewsLanding() {
    renderReviewsList($('reviewsLandingList'), state.lastReviews);
  }
  function loadReviewsLanding() {
    var el = $('reviewsLandingList');
    api('/api/reviews').then(function (data) {
      var reviews = asArray(data, ['reviews', 'items']);
      state.lastReviews = reviews;
      renderReviewsList(el, reviews);
    }).catch(function () {
      if (el) el.innerHTML = '<p class="muted">' + esc(t('reviewsLoadFail')) + '</p>';
    });
  }
  function loadReviewsApp() {
    var el = $('reviewsAppList');
    var box = $('myReviewBox');
    api('/api/reviews').then(function (data) {
      var reviews = asArray(data, ['reviews', 'items']);
      state.lastReviews = reviews;
      renderReviewsList(el, reviews);
      renderReviewsLanding();
      // Show the customer's own review, if any (matched by email/name).
      var mine = null;
      if (state.customer) {
        var email = (state.customer.email || '').toLowerCase();
        var name = (state.customer.name || '').toLowerCase();
        reviews.forEach(function (r) {
          var re = String(pick(r, ['email']) || '').toLowerCase();
          var rn = String(pick(r, ['name']) || '').toLowerCase();
          if ((email && re === email) || (name && rn === name)) mine = r;
        });
      }
      state.myReview = mine;
      if (box) {
        if (mine) {
          box.innerHTML = '<div class="notice"><strong>' + esc(t('myReviewTitle')) + '</strong><div class="review-stars">' + esc(reviewStars(pick(mine, ['rating', 'stars']))) + '</div><p>' + esc(String(pick(mine, ['text', 'comment', 'review']) || '')) + '</p></div>';
        } else box.innerHTML = '';
      }
    }).catch(function (err) {
      if (err && err.isAuth) { showLogin(); return; }
      if (el) el.innerHTML = '<p class="muted">' + esc(t('reviewsLoadFail')) + '</p>';
    });
  }
  function submitReview() {
    showErr('reviewError', null);
    var text = ($('reviewText').value || '').trim();
    if (!text) { showErr('reviewError', t('reviewEnterText')); return; }
    var btn = $('reviewSubmitBtn');
    if (btn) btn.disabled = true;
    api('/api/reviews', { method: 'POST', body: { rating: state.reviewRating, text: text.slice(0, 500) } })
      .then(function () {
        toast(t('reviewSent'));
        $('reviewText').value = '';
        loadReviewsApp();
      })
      .catch(function (err) {
        if (err && err.isAuth) { showLogin(); toast(t('sessionExpired')); return; }
        if (err && err.status === 400) showErr('reviewError', t('reviewNeedCreation'));
        else showErr('reviewError', errMsg(err, t('errGeneric')));
      })
      .finally(function () { if (btn) btn.disabled = false; });
  }

  /* ---------------- Promo / referral / phone (wallet) ---------------- */
  function loadReferral() {
    var codeEl = $('referralCode');
    var linkEl = $('referralLink');
    var statsEl = $('referralStats');
    api('/api/referral').then(function (data) {
      var code = pick(data, ['code', 'referralCode']) || '';
      var referred = pick(data, ['referredCount', 'referred', 'count']) || 0;
      var bonus = pick(data, ['bonusEarned', 'bonus', 'earned']) || 0;
      if (codeEl) codeEl.textContent = code || '—';
      if (linkEl) linkEl.textContent = code ? (window.location.origin + window.location.pathname + '?ref=' + code) : '—';
      if (statsEl) statsEl.textContent = t('referralStats', { referred: referred, bonus: bonus });
    }).catch(function () {
      if (codeEl) codeEl.textContent = '—';
      if (linkEl) linkEl.textContent = '—';
    });
  }
  function copyReferralLink() {
    var linkEl = $('referralLink');
    var link = linkEl ? linkEl.textContent : '';
    if (!link || link === '—') return;
    var done = function () { toast(t('linkCopied')); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done).catch(function () { fallbackCopy(link); done(); });
    } else { fallbackCopy(link); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }
  function redeemPromo() {
    var input = $('promoInput');
    var msg = $('promoMsg');
    var code = (input.value || '').trim();
    if (msg) { msg.textContent = ''; msg.className = 'field-hint'; }
    if (!code) { if (msg) { msg.textContent = t('promoEnterCode'); msg.className = 'field-hint err'; } return; }
    var btn = $('promoApplyBtn');
    if (btn) btn.disabled = true;
    api('/api/promo/redeem', { method: 'POST', body: { code: code } })
      .then(function (data) {
        var bonus = pick(data, ['bonusCredits', 'bonus', 'credits']) || 0;
        var bal = pick(data, ['balance', 'walletBalance']);
        if (bal !== undefined && bal !== null) { state.walletBalance = Number(bal); updateWalletUI(); }
        if (msg) { msg.textContent = t('promoSuccess', { n: bonus }); msg.className = 'field-hint ok'; }
        input.value = '';
        refreshBalance();
      })
      .catch(function (err) {
        if (err && err.isAuth) { showLogin(); toast(t('sessionExpired')); return; }
        if (msg) { msg.textContent = errMsg(err, t('errGeneric')); msg.className = 'field-hint err'; }
      })
      .finally(function () { if (btn) btn.disabled = false; });
  }
  function savePhone() {
    var input = $('phoneInput');
    var msg = $('phoneMsg');
    var phone = (input.value || '').trim();
    if (msg) { msg.textContent = ''; msg.className = 'field-hint'; }
    if (!phone) { if (msg) { msg.textContent = t('phoneEnter'); msg.className = 'field-hint err'; } return; }
    var btn = $('phoneSaveBtn');
    if (btn) btn.disabled = true;
    api('/api/profile', { method: 'POST', body: { phone: phone } })
      .then(function () {
        if (msg) { msg.textContent = t('phoneSaved'); msg.className = 'field-hint ok'; }
      })
      .catch(function (err) {
        if (err && err.isAuth) { showLogin(); toast(t('sessionExpired')); return; }
        if (msg) { msg.textContent = errMsg(err, t('errGeneric')); msg.className = 'field-hint err'; }
      })
      .finally(function () { if (btn) btn.disabled = false; });
  }

  /* ---------------- Notifications ---------------- */
  function refreshNotifCount() {
    if (!state.customer) return;
    api('/api/notifications/unread-count').then(function (data) {
      var count = Number(pick(data, ['count', 'unreadCount', 'unread']) || 0);
      state.notifUnread = count;
      var badge = $('notifBadge');
      if (badge) {
        badge.textContent = String(count);
        badge.hidden = count <= 0;
      }
    }).catch(function () { /* badge stays as-is */ });
  }
  function loadNotifications() {
    var list = $('notifList');
    if (list) list.innerHTML = '<p class="muted">' + esc(t('notifLoading')) + '</p>';
    api('/api/notifications').then(function (data) {
      var items = asArray(data, ['notifications', 'items']);
      items.sort(function (a, b) {
        var da = new Date(pick(a, ['createdAt', 'created_at', 'date']) || 0).getTime();
        var db = new Date(pick(b, ['createdAt', 'created_at', 'date']) || 0).getTime();
        return db - da;
      });
      if (!items.length) {
        if (list) list.innerHTML = '<p class="muted">' + esc(t('notifEmpty')) + '</p>';
        return;
      }
      if (list) {
        list.innerHTML = items.map(function (n) {
          var msg = pick(n, ['message', 'text', 'title']) || '';
          var created = pick(n, ['createdAt', 'created_at', 'date']);
          var read = !!pick(n, ['read']);
          return '<div class="notif-item' + (read ? '' : ' unread') + '"><p>' + esc(String(msg)) + '</p>' +
            (created ? '<p class="notif-date">' + esc(new Date(created).toLocaleString()) + '</p>' : '') + '</div>';
        }).join('');
      }
      // Mark all as read once opened.
      items.forEach(function (n) {
        var id = pick(n, ['id']);
        if (id && !pick(n, ['read'])) {
          api('/api/notifications/' + encodeURIComponent(id) + '/read', { method: 'POST', body: {} }).catch(function () {});
        }
      });
      state.notifUnread = 0;
      var badge = $('notifBadge');
      if (badge) badge.hidden = true;
    }).catch(function (err) {
      if (err && err.isAuth) { showLogin(); return; }
      if (list) list.innerHTML = '<p class="muted">' + esc(t('notifLoadFail')) + '</p>';
    });
  }
  function toggleNotifPanel() {
    var panel = $('notifPanel');
    if (!panel) return;
    var willOpen = panel.hidden;
    panel.hidden = !willOpen;
    var bell = $('notifBell');
    if (bell) bell.setAttribute('aria-pressed', willOpen ? 'true' : 'false');
    if (willOpen) loadNotifications();
  }

  /* ---------------- Wiring ---------------- */
  function bindChips(containerId, onPick) {
    var c = $(containerId);
    if (!c) return;
    c.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.classList || !t.classList.contains('chip')) return;
      c.querySelectorAll('.chip').forEach(function (ch) { ch.classList.remove('active'); });
      t.classList.add('active');
      onPick(t.getAttribute('data-val'));
    });
  }

  function init() {
    // Language: saved choice, default Urdu.
    try {
      var savedLang = localStorage.getItem(LS_LANG);
      if (savedLang === 'en' || savedLang === 'ur') state.lang = savedLang;
    } catch (e) {}
    // Referral: ?ref= in the URL wins, else saved value.
    try {
      var q0 = new URLSearchParams(window.location.search);
      var ref0 = q0.get('ref');
      if (ref0) {
        state.referralCode = ref0;
        try { localStorage.setItem(LS_REF, ref0); } catch (e) {}
      } else {
        var savedRef = localStorage.getItem(LS_REF);
        if (savedRef) state.referralCode = savedRef;
      }
    } catch (e) {}
    if (state.referralCode) {
      var refInput = $('referralInput');
      if (refInput) refInput.value = state.referralCode;
    }
    // Restore theme + volume.
    try {
      var savedTheme = localStorage.getItem(LS_THEME);
      if (savedTheme && (savedTheme === 'cars' || savedTheme === 'montage' || savedTheme === 'band')) state.theme = savedTheme;
      var savedVol = localStorage.getItem(LS_VOLUME);
      if (savedVol !== null && !isNaN(Number(savedVol))) {
        state.volume = Math.max(0, Math.min(100, Math.round(Number(savedVol))));
        if (state.volume > 0) state.prevVolume = state.volume;
      }
    } catch (e) {}
    state.muted = true; // autoplay starts muted (browser rule); first tap unmutes.
    applyTheme(state.theme);
    updateSoundUI();

    // Language + billing controls.
    document.querySelectorAll('.lang-btn').forEach(function (b) {
      b.addEventListener('click', function () { setLang(b.getAttribute('data-lang')); });
    });
    document.querySelectorAll('.billing-btn').forEach(function (b) {
      b.addEventListener('click', function () { setBilling(b.getAttribute('data-billing')); });
    });
    // Referral input on the login view.
    var refField = $('referralInput');
    if (refField) refField.addEventListener('input', function (ev) {
      state.referralCode = (ev.target.value || '').trim();
      try { localStorage.setItem(LS_REF, state.referralCode); } catch (e) {}
    });

    // Theme + sound controls.
    document.querySelectorAll('.theme-btn').forEach(function (b) {
      b.addEventListener('click', function () { applyTheme(b.getAttribute('data-theme')); });
    });
    $('btnSound').addEventListener('click', toggleSound);
    $('volSlider').addEventListener('input', function (ev) { setVolume(Number(ev.target.value), true); });
    $('volSlider').addEventListener('change', function (ev) { setVolume(Number(ev.target.value), true); });

    // Landing.
    $('btnStart').addEventListener('click', function () { showLogin(); setLoginStep(1); });
    $('footLogin').addEventListener('click', function (ev) { ev.preventDefault(); showLogin(); setLoginStep(1); });
    $('footPlans').addEventListener('click', function () { showLanding(); });
    $('brandHome').addEventListener('click', function (ev) { ev.preventDefault(); showLanding(); });

    // Login.
    $('btnLoginBack').addEventListener('click', showLanding);
    $('btnGoogle').addEventListener('click', googleLogin);
    $('btnSendCode').addEventListener('click', function () {
      var email = ($('loginEmail').value || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showErr('loginError1', t('emailInvalid'));
        return;
      }
      sendCode(email, false);
    });
    $('loginEmail').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') $('btnSendCode').click(); });
    $('btnToStep3').addEventListener('click', function () {
      var code = ($('loginCode').value || '').trim();
      if (!/^\d{6}$/.test(code)) { showErr('loginError2', t('codeEnter')); return; }
      showErr('loginError2', null);
      setLoginStep(3);
      ensureRecaptcha();
    });
    $('loginCode').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') $('btnToStep3').click(); });
    $('loginCode').addEventListener('input', function (ev) {
      ev.target.value = ev.target.value.replace(/\D/g, '').slice(0, 6);
    });
    $('btnResend').addEventListener('click', function () {
      if (state.loginEmail) sendCode(state.loginEmail, true);
    });
    $('backToStep1').addEventListener('click', function () { setLoginStep(1); });
    $('backToStep2').addEventListener('click', function () { setLoginStep(2); });
    $('btnVerify').addEventListener('click', verifyLogin);

    // App shell.
    $('btnLogout').addEventListener('click', doLogout);
    document.querySelectorAll('.tab-btn').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
    });
    $('videoModel').addEventListener('change', updateVideoCost);
    $('imageModel').addEventListener('change', updateImageCost);
    $('imageSize').addEventListener('change', function (ev) { state.imageSize = ev.target.value; updateImageCost(); });
    bindChips('videoSeconds', function (v) { state.videoSel.seconds = Number(v); updateVideoCost(); });
    bindChips('videoAspect', function (v) { state.videoSel.aspect = v; updateVideoCost(); });
    bindChips('videoRes', function (v) { state.videoSel.resolution = v; updateVideoCost(); });
    $('videoSubmit').addEventListener('click', submitVideo);
    $('imageSubmit').addEventListener('click', submitImage);
    $('chatSend').addEventListener('click', sendChat);
    $('chatInput').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); sendChat(); }
    });
    $('btnGalleryRefresh').addEventListener('click', loadGallery);
    // Promo / referral / phone (wallet tab).
    $('promoApplyBtn').addEventListener('click', redeemPromo);
    $('promoInput').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') redeemPromo(); });
    $('referralCopyBtn').addEventListener('click', copyReferralLink);
    $('phoneSaveBtn').addEventListener('click', savePhone);
    // Reviews (in-app tab).
    $('reviewSubmitBtn').addEventListener('click', submitReview);
    bindChips('reviewStars', function (v) { state.reviewRating = Number(v); });
    // Notifications.
    $('notifBell').addEventListener('click', toggleNotifPanel);
    $('notifClose').addEventListener('click', function () { hide($('notifPanel')); });

    // Owner.
    $('ownerLink').addEventListener('click', showOwner);
    $('btnOwnerBack').addEventListener('click', showLanding);
    $('btnOwnerLogin').addEventListener('click', adminLogin);
    $('ownerPin').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') adminLogin(); });
    $('btnAdminRefresh').addEventListener('click', loadAdmin);
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-admin-act')) {
        adminOrderAction(t.getAttribute('data-id'), t.getAttribute('data-admin-act'));
      }
    });

    // Boot: public data first, then session check.
    setLang(state.lang, false);
    loadConfig();
    loadPool();
    loadReviewsLanding();
    renderPlans();
    setLoginStep(1);
    checkSession().then(function (loggedIn) {
      if (loggedIn) { enterApp(); return; }
      var q = new URLSearchParams(window.location.search);
      if (q.get('auth') === 'error' || q.get('login') === 'error') {
        showLogin();
        toast(t('googleFail'));
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
