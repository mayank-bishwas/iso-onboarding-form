'use strict';

const express = require('express');
const { getSql } = require('../../db');

function createMerchantsRouter() {
  const router = express.Router();

  router.get('/', async (req, res) => {
    try {
      const sql = getSql();
      const merchants = await sql`SELECT * FROM merchants ORDER BY created_at DESC`;
      return res.status(200).json({
        success: true,
        data: merchants
      });
    } catch (error) {
      console.error('Error fetching merchants:', error);
      return res.status(500).json({
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Failed to fetch merchants'
        }
      });
    }
  });

  router.post('/', async (req, res) => {
    try {
      const sql = getSql();
      const { full_name, email, personal_email, personal_phone, business_name, business_email, business_whatsapp, other_contact, business_location, service_areas, business_hours, business_phone, website, social_media, marketplaces, story, colour_preference, favourite_brands, reference_website } = req.body;

      if (!full_name || !email || !business_name) {
        return res.status(422).json({
          success: false,
          error: {
            code: 'MISSING_REQUIRED_FIELDS',
            message: 'Missing required fields: full_name, email, business_name'
          }
        });
      }

      const merchant_number = `MHT-${Date.now().toString(36).substring(2, 8)}`;
      const result = await sql`
        INSERT INTO merchants (
          merchant_number, full_name, email, personal_email, personal_phone,
          business_name, business_email, business_whatsapp, other_contact, business_location,
          service_areas, business_hours, business_phone, website, social_media, marketplaces, story, colour_preference, favourite_brands, reference_website, created_at, updated_at
        )
        VALUES (
          ${merchant_number}, ${full_name}, ${email}, ${personal_email}, ${personal_phone},
          ${business_name}, ${business_email}, ${business_whatsapp}, ${other_contact}, ${business_location},
          ${service_areas}, ${business_hours}, ${business_phone}, ${website}, ${social_media}, ${marketplaces}, ${story}, ${colour_preference}, ${favourite_brands}, ${reference_website}, NOW(), NOW()
        )
        RETURNING id
      `;
      const inserted = await sql`SELECT * FROM merchants WHERE id = ${result[0].id}`;
      return res.status(201).json({
        success: true,
        data: inserted[0]
      });
    } catch (error) {
      console.error('Error creating merchant:', error);
      return res.status(500).json({
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Failed to create merchant'
        }
      });
    }
  });

  return router;
}

module.exports = { createMerchantsRouter };
