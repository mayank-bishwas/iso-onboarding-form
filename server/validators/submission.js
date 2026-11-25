'use strict';

/**
 * Validates the submission payload.
 *
 * Checks that the request body is a valid JSON object and contains the
 * required fields expected by the onboarding form submission contract.
 * Returns a structured result object:
 *   { success: true, data: { ... } }
 *   { success: false, statusCode: number, error: { code, message } }
 */
function validateSubmission(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      success: false,
      statusCode: 400,
      error: {
        code: 'INVALID_PAYLOAD',
        message: 'Request body must be a JSON object.'
      }
    };
  }

  const requiredFields = ['fullName', 'email'];
  const missingFields = requiredFields.filter(field => {
    const value = body[field];
    return value === undefined || value === null || value === '';
  });

  if (missingFields.length > 0) {
    return {
      success: false,
      statusCode: 422,
      error: {
        code: 'MISSING_REQUIRED_FIELDS',
        message: `Missing required fields: ${missingFields.join(', ')}.`
      }
    };
  }

  // Validate email format if present
  if (body.email && typeof body.email === 'string') {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(body.email)) {
      return {
        success: false,
        statusCode: 422,
        error: {
          code: 'INVALID_EMAIL',
          message: 'The email field must be a valid email address.'
        }
      };
    }
  }

  const asArray = value => (Array.isArray(value) ? value : []);
  const submittedBy = body.submittedBy || body.submitted_by;
  const normalizedSubmittedBy = submittedBy === 'isellonline_team'
    ? 'isellonline_team'
    : 'business_owner_or_representative';

  return {
    success: true,
    data: {
      ...body,
      fullName: body.fullName,
      email: body.email,
      submittedBy: normalizedSubmittedBy,
      submitted_by: normalizedSubmittedBy,
      acknowledgementAccepted: body.acknowledgementAccepted === true,
      submittedAt: body.submittedAt || new Date().toISOString(),
      productsServices: asArray(body.productsServices),
      licences: asArray(body.licences),
      submissionFiles: asArray(body.submissionFiles || body.uploadedFiles)
    }
  };
}

module.exports = { validateSubmission };