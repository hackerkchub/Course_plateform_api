import { sendSuccess } from '../../utils/response.js';
import * as homepageService from './homepage.service.js';

export async function getPublicHomepage(req, res, next) {
  try {
    const payload = await homepageService.getPublicHomepageData();
    return sendSuccess(res, 'Homepage content retrieved successfully', payload, 200);
  } catch (error) {
    next(error);
  }
}

export async function getAdminHomepage(req, res, next) {
  try {
    const payload = await homepageService.getAdminHomepageOverview();
    return sendSuccess(res, 'Admin homepage management data retrieved', payload, 200);
  } catch (error) {
    next(error);
  }
}

export async function updateHomepageSettings(req, res, next) {
  try {
    const settings = await homepageService.updateAdminHomepageSettings(
      req.body,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Homepage settings updated successfully', { settings }, 200);
  } catch (error) {
    next(error);
  }
}

export async function updateHomepageSections(req, res, next) {
  try {
    const sections = await homepageService.updateAdminHomepageSections(
      req.body.sections,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Homepage sections updated successfully', { sections }, 200);
  } catch (error) {
    next(error);
  }
}

export async function createTestimonial(req, res, next) {
  try {
    const testimonial = await homepageService.createAdminTestimonial(
      req.body,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Testimonial created successfully', { testimonial }, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateTestimonial(req, res, next) {
  try {
    const testimonial = await homepageService.updateAdminTestimonial(
      req.params.id,
      req.body,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Testimonial updated successfully', { testimonial }, 200);
  } catch (error) {
    next(error);
  }
}

export async function deleteTestimonial(req, res, next) {
  try {
    const deleted = await homepageService.deleteAdminTestimonial(
      req.params.id,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Testimonial deleted successfully', deleted, 200);
  } catch (error) {
    next(error);
  }
}

export async function createSuccessStory(req, res, next) {
  try {
    const success_story = await homepageService.createAdminSuccessStory(
      req.body,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Success story created successfully', { success_story }, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateSuccessStory(req, res, next) {
  try {
    const success_story = await homepageService.updateAdminSuccessStory(
      req.params.id,
      req.body,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Success story updated successfully', { success_story }, 200);
  } catch (error) {
    next(error);
  }
}

export async function deleteSuccessStory(req, res, next) {
  try {
    const deleted = await homepageService.deleteAdminSuccessStory(
      req.params.id,
      req.user.id,
      req.ip
    );
    return sendSuccess(res, 'Success story deleted successfully', deleted, 200);
  } catch (error) {
    next(error);
  }
}

export async function createFaq(req, res, next) {
  try {
    const faq = await homepageService.createAdminFaq(req.body, req.user.id, req.ip);
    return sendSuccess(res, 'FAQ created successfully', { faq }, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateFaq(req, res, next) {
  try {
    const faq = await homepageService.updateAdminFaq(req.params.id, req.body, req.user.id, req.ip);
    return sendSuccess(res, 'FAQ updated successfully', { faq }, 200);
  } catch (error) {
    next(error);
  }
}

export async function deleteFaq(req, res, next) {
  try {
    const deleted = await homepageService.deleteAdminFaq(req.params.id, req.user.id, req.ip);
    return sendSuccess(res, 'FAQ deleted successfully', deleted, 200);
  } catch (error) {
    next(error);
  }
}

export default {
  getPublicHomepage,
  getAdminHomepage,
  updateHomepageSettings,
  updateHomepageSections,
  createTestimonial,
  updateTestimonial,
  deleteTestimonial,
  createSuccessStory,
  updateSuccessStory,
  deleteSuccessStory,
  createFaq,
  updateFaq,
  deleteFaq,
};
