// Public contact form (no authentication required)
const { APP_CONFIG, HTTP_STATUS } = require('../../config/constants');
const { button, details, emailLayout, escapeHtml, multiline, paragraph, siteUrl } = require('../../services/email/layout');
const { sendEmail } = require('../../services/email/brevoService');

// @desc    Submit contact form
// @route   POST /api/customer/contact
// @access  Public
const submitContactForm = async (req, res) => {
  try {
    const Contact = require('../../models/ContactSubmission');

    const {
      name,
      email,
      orderNumber,
      subject,
      message,
    } = req.body;

    // Validation
    if (!name || !email || !subject || !message) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Name, email, subject, and message are required',
      });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Invalid email format',
      });
    }

    // Create contact submission
    const contact = await Contact.create({
      name,
      email,
      orderNumber,
      subject,
      message,
      category: 'General',
      status: 'new',
    });

    // Send confirmation email to customer
    try {
      await sendEmail({
        to: email,
        subject: 'We have your message',
        html: emailLayout({
          title: 'Thanks for getting in touch',
          body: [
            paragraph(`Hello ${escapeHtml(name)},`),
            paragraph('We have your message and aim to reply within 24 hours.'),
            paragraph(`<strong>${escapeHtml(subject)}</strong><br>${multiline(message)}`),
          ].join('\n'),
        }),
      });
    } catch (emailError) {
      console.error('Confirmation email failed:', emailError);
    }

    // Send notification to admin
    try {
      await sendEmail({
        to: APP_CONFIG.ADMIN_EMAIL,
        replyTo: email,
        subject: `New message: ${subject}`,
        html: emailLayout({
          title: 'New message from the website',
          body: [
            details([['From', name], ['Email', email], ['Order number', orderNumber], ['Subject', subject]]),
            paragraph(multiline(message)),
            button('Open messages', siteUrl('/panel/contact-submissions')),
          ].join('\n'),
        }),
      });
    } catch (emailError) {
      console.error('Admin notification failed:', emailError);
    }

    res.status(HTTP_STATUS.CREATED).json({
      success: true,
      message: 'Your message has been sent successfully. We will get back to you soon!',
      data: {
        id: contact._id,
        status: contact.status,
      },
    });
  } catch (error) {
    console.error('Submit Contact Form Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to submit contact form',
      error: error.message,
    });
  }
};

// @desc    Get contact form categories
// @route   GET /api/customer/contact/categories
// @access  Public
const getContactCategories = async (req, res) => {
  try {
    const categories = [
      'General Inquiry',
      'Order Support',
      'Device Questions',
      'Payment Issues',
      'Technical Support',
      'Partnership',
      'Feedback',
      'Complaint',
    ];

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: categories,
    });
  } catch (error) {
    console.error('Get Contact Categories Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch categories',
      error: error.message,
    });
  }
};

// @desc    Subscribe to newsletter
// @route   POST /api/customer/contact/newsletter
// @access  Public
const subscribeNewsletter = async (req, res) => {
  try {
    const Newsletter = require('../../models/Newsletter');

    const { email } = req.body;

    if (!email) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Email is required',
      });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Invalid email format',
      });
    }

    // Check if already subscribed
    const existingSubscription = await Newsletter.findOne({ email });

    if (existingSubscription) {
      if (existingSubscription.status === 'active') {
        return res.status(HTTP_STATUS.BAD_REQUEST).json({
          success: false,
          message: 'This email is already subscribed to our newsletter',
        });
      } else {
        // Reactivate subscription
        existingSubscription.status = 'active';
        await existingSubscription.save();

        return res.status(HTTP_STATUS.OK).json({
          success: true,
          message: 'Newsletter subscription reactivated successfully!',
        });
      }
    }

    // Create new subscription
    await Newsletter.create({
      email,
      status: 'active',
    });

    // Send welcome email
    try {
      await sendEmail({
        to: email,
        subject: 'You’re on the list',
        html: emailLayout({
          title: 'Thanks for signing up',
          body: [
            paragraph('We’ll send you phone selling tips, price news and offers now and then.'),
            paragraph('Changed your mind? Reply to this email and we’ll take you off the list.'),
            button('See what your phone is worth', siteUrl('/sell-your-phone')),
          ].join('\n'),
        }),
      });
    } catch (emailError) {
      console.error('Welcome email failed:', emailError);
    }

    res.status(HTTP_STATUS.CREATED).json({
      success: true,
      message: 'Successfully subscribed to newsletter!',
    });
  } catch (error) {
    console.error('Subscribe Newsletter Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to subscribe to newsletter',
      error: error.message,
    });
  }
};

module.exports = {
  submitContactForm,
  getContactCategories,
  subscribeNewsletter,
};
