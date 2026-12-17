const RecyclerApplication = require('../../models/RecyclerApplication');
const Recycler = require('../../models/Recycler');
const { HTTP_STATUS } = require('../../config/constants');
const { sendVerificationCode } = require('../../services/recyclerEmailVerification');

/**
 * Submit a new recycler application
 */
const submitApplication = async (req, res) => {
  try {
    const { name, email, phone, companyName, website, businessDescription } = req.body;

    // Validate required fields
    if (!name || !email || !phone || !companyName) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Please provide all required fields: name, email, phone, and company name',
      });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Please provide a valid email address',
      });
    }

    // Phone validation (basic - at least 10 digits)
    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Please provide a valid phone number',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const details = {
      name: name.trim(),
      email: normalizedEmail,
      phone: phone.trim(),
      companyName: companyName.trim(),
      website: website ? website.trim() : undefined,
      businessDescription: businessDescription ? businessDescription.trim() : undefined,
    };

    // An approved seller already has an account and should log in instead
    const existingRecycler = await Recycler.findOne({ email: normalizedEmail });
    if (existingRecycler) {
      return res.status(HTTP_STATUS.CONFLICT).json({
        success: false,
        message: 'An account with this email already exists. Please log in to the recycler portal.',
      });
    }

    // Check if application already exists with this email
    const existingApplication = await RecyclerApplication.findOne({
      email: normalizedEmail,
      status: { $in: ['pending', 'approved'] }
    }).sort({ createdAt: -1, _id: -1 });

    if (existingApplication && (existingApplication.status === 'approved' || existingApplication.emailVerified)) {
      return res.status(HTTP_STATUS.CONFLICT).json({
        success: false,
        message: existingApplication.status === 'approved'
          ? 'An application with this email has already been approved'
          : 'An application with this email is already pending review',
      });
    }

    // A pending application whose email was never verified is the applicant trying again:
    // keep their latest details and send a fresh code instead of rejecting them.
    let application;
    if (existingApplication) {
      application = Object.assign(existingApplication, details);
    } else {
      application = new RecyclerApplication({ ...details, status: 'pending', emailVerified: false });
    }

    await application.save();

    // Email the applicant a 6-digit code; they must verify before they can log in
    let verificationEmailSent = true;
    try {
      await sendVerificationCode(normalizedEmail, application.name);
    } catch (emailError) {
      console.error('Recycler verification email failed:', emailError.message);
      verificationEmailSent = false;
    }

    // TODO: Send email notification to admin team

    return res.status(existingApplication ? HTTP_STATUS.OK : HTTP_STATUS.CREATED).json({
      success: true,
      message: verificationEmailSent
        ? `Application received. We've sent a 6-digit code to ${normalizedEmail} to verify your email.`
        : 'Application received, but we could not send the verification email. Please request a new code.',
      data: {
        applicationId: application._id,
        status: application.status,
        submittedAt: application.createdAt,
        email: normalizedEmail,
        requiresEmailVerification: true,
        verificationEmailSent,
      },
    });
  } catch (error) {
    console.error('Error submitting recycler application:', error);
    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'An error occurred while submitting your application. Please try again.',
    });
  }
};

module.exports = {
  submitApplication,
};
