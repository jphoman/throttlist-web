// Single source for Terms, Privacy and Cookies text (Settings → Legal and signup).

export const UPDATED = 'Last updated: December 6, 2026'
export const COMPANY = 'Cappuccino Moto LLC'
export const MAILING_ADDRESS = '2639 Erie Ave (PO Box 8114), Cincinnati, OH 45208-9998'

export const TERMS_SECTIONS = [
  {
    heading: 'About These Terms',
    body: `Throttlist is operated by ${COMPANY} ("we", "us"), ${MAILING_ADDRESS}. These Terms are an agreement between you and ${COMPANY}.`,
  },
  {
    heading: '1. Who Can Use Throttlist',
    body: `You must be at least 18 years old to create an account. By signing up, you confirm you meet this requirement and that the information you provide is accurate and up to date.`,
  },
  {
    heading: '2. Your Account',
    body: `You're responsible for keeping your login credentials secure. Don't share your password with anyone. If you think your account has been compromised, contact us immediately. You may only operate one account per person.`,
  },
  {
    heading: "3. What You Can and Can't Do",
    body: `You agree not to:\n\n• Harass, bully, or threaten other users\n• Post spam, fake content, or deliberately misleading information\n• Impersonate another person, brand, or public figure\n• Post illegal content or content that infringes someone else's intellectual property rights\n• Scrape, mirror, or redistribute Throttlist content without written permission\n• Use bots, scrapers, or other automated tools to access or interact with the platform`,
  },
  {
    heading: '3a. Zero Tolerance for Objectionable Content',
    body: `Throttlist has zero tolerance for objectionable content and abusive users. Do not post content that is hateful, sexually explicit, violent, threatening, harassing, or that endangers anyone. Every post, comment, profile and message can be reported from its ••• menu, and any user can be blocked. We review reports within 24 hours, remove content that violates these terms, and remove the accounts of users who post it.`,
  },
  {
    heading: '4. Content You Post',
    body: `You own the photos, captions, build details, and other content you share on Throttlist. By posting, you grant ${COMPANY} a non-exclusive, royalty-free, worldwide license to display, distribute, and promote your content on the platform and in marketing materials. You can delete your content at any time, which ends this license going forward.`,
  },
  {
    heading: '4a. Affiliate Links',
    body: `Some product links on Throttlist are affiliate links: when you buy through them, Throttlist may earn a commission from the retailer at no extra cost to you. As an Amazon Associate, Throttlist earns from qualifying purchases. We record which post or build a link was tapped from so commissions can be attributed to the creator who posted it. Commission amounts are set by retailers and are never guaranteed.`,
  },
  {
    heading: '5. Account Termination',
    body: `We may suspend or permanently remove accounts that violate these terms. In serious cases — harassment, illegal content, coordinated abuse — we may act without prior notice. You can delete your account at any time from Settings → Your Data → Delete Account.`,
  },
  {
    heading: '6. Limitation of Liability',
    body: `Throttlist is provided as-is. We're not responsible for content posted by other users, service interruptions, or any indirect, incidental, or consequential damages arising from your use of the platform. Our total liability to you is limited to the greater of $100 or the amount you paid us in the last 12 months.`,
  },
  {
    heading: '7. Changes to These Terms',
    body: `We'll post updates here and, for significant changes, notify you in the app. Continued use of Throttlist after an update means you accept the revised terms.`,
  },
  {
    heading: '8. Governing Law',
    body: `These terms are governed by the laws of the State of Ohio, United States, without regard to its conflict-of-law rules. Disputes will be resolved in the state or federal courts located in Ohio.`,
  },
  {
    heading: 'Questions?',
    body: `Email us at legal@throttlist.com, or write to ${COMPANY}, ${MAILING_ADDRESS}.`,
  },
]

export const PRIVACY_SECTIONS = [
  {
    heading: '1. What We Collect',
    body: `When you use Throttlist, we collect:\n\n• Account information: your name, username, email address, and password (stored encrypted)\n• Content you post: photos, captions, comments, build details, part lists, and tags\n• Usage data: which posts you view, like, or comment on; how you navigate the app; time spent on features\n• Device information: device type, operating system version, and app version\n• Approximate location: derived from your IP address. We do not request precise GPS location.`,
  },
  {
    heading: '1a. Affiliate Link Taps',
    body: `When you tap a product link, we record the link, the post or build it came from, the creator who posted it, your account (if signed in), and the time. We use this to attribute commissions to creators, show creators how their links perform, and detect abuse.`,
  },
  {
    heading: '2. How We Use Your Data',
    body: `We use your information to:\n\n• Operate and improve Throttlist\n• Personalize your feed and surface builds you're likely to enjoy\n• Send you notifications about activity on your content\n• Measure and analyze platform usage so we can fix bugs and prioritize features\n• Detect and prevent spam, abuse, and policy violations`,
  },
  {
    heading: '3. Who We Share It With',
    body: `We do not sell your personal data. We share it only with:\n\n• Supabase, which hosts our database, sign-in and photo storage\n• Expo, which builds and delivers the app\n• Microlink (microlink.io), which receives a product link you paste so we can show its title and preview image\n• Retailers and affiliate networks such as Amazon, which receive the product link you tap with Throttlist's affiliate tag (not your name or email)\n• Law enforcement or government authorities when required by law or to protect user safety`,
  },
  {
    heading: '4. Your Rights',
    body: `You can:\n\n• Edit or delete your posts at any time from within the app\n• Export a copy of your data from Settings → Your Data → Export Content\n• Delete your account from Settings → Your Data → Delete Account. Your account, content and photos are deleted immediately\n• Email privacy@throttlist.com with any other data request\n• Opt out of non-essential communications from your notification settings`,
  },
  {
    heading: '5. Data Retention',
    body: `We keep your data for as long as your account is active. After you delete your account, your personal data is queued for deletion within 30 days. Encrypted backups may retain data for up to 90 additional days before being permanently purged.`,
  },
  {
    heading: '6. Security',
    body: `We use industry-standard security measures including encrypted connections (HTTPS), hashed passwords, and access controls on our infrastructure. No system is 100% secure, so we also recommend using a strong, unique password and enabling any available two-factor authentication.`,
  },
  {
    heading: 'Contact',
    body: `For privacy questions or data requests, email us at privacy@throttlist.com, or write to ${COMPANY}, ${MAILING_ADDRESS}.`,
  },
]

export const COOKIES_SECTIONS = [
  {
    heading: 'What Are Cookies?',
    body: `Cookies are small text files stored on your device that help us recognize you across sessions and remember your preferences. We also use similar technologies like local storage and session tokens to keep you logged in and personalize your experience.`,
  },
  {
    heading: 'Essential Cookies',
    body: `These are required for Throttlist to function. They include your authentication session token, which keeps you logged in between visits. You cannot opt out of essential cookies without also logging out of the app.`,
  },
  {
    heading: 'Analytics Cookies',
    body: `These help us understand how people use Throttlist — which features are popular, where users drop off, and how the app performs across different devices. Data collected for analytics is aggregated and does not personally identify you.`,
  },
  {
    heading: 'Preference Cookies',
    body: `These remember your settings and display preferences across sessions, so you don't have to reconfigure things every time you open the app.`,
  },
  {
    heading: 'How to Opt Out',
    body: `You can clear cookies and local storage through your browser or device settings at any time. Clearing essential cookies will log you out of Throttlist.\n\nTo opt out of analytics tracking specifically, email us at privacy@throttlist.com and we will disable analytics for your account.`,
  },
  {
    heading: 'Changes to This Policy',
    body: `We may update this policy as our practices evolve. We'll post the latest version here with an updated date at the top.`,
  },
  {
    heading: 'Contact',
    body: `Questions? Email privacy@throttlist.com`,
  },
]
