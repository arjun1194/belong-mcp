const axios = require('axios');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const envPath = path.resolve(__dirname, '.env');

class BelongClient {
  constructor() {
    this.baseURL = 'https://residentapi.belongapp.in';
    this.env = {};
    this.loadEnv();
  }

  loadEnv() {
    if (fs.existsSync(envPath)) {
      this.env = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
    }
  }

  saveEnv() {
    const content = Object.entries(this.env).map(([k, v]) => `${k}=${v}`).join('\n');
    fs.writeFileSync(envPath, content, { mode: 0o600 });
  }

  get isAuthenticated() {
    return !!(this.env.ACCESS_TOKEN && this.env.REFRESH_TOKEN);
  }

  get hasRefreshToken() {
    return !!this.env.REFRESH_TOKEN;
  }

  // ── Authentication ────────────────────────────────────────────────

  async requestOtp(mobileNumber) {
    const response = await axios.post(`${this.baseURL}/api/auth/register/`, {
      mobile_number: mobileNumber
    }, {
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'okhttp/5.1.0' }
    });
    if (response.data?.status !== 'SUCCESS') {
      throw new Error(response.data?.message || 'Failed to send OTP');
    }
    this.env.MOBILE_NUMBER = mobileNumber;
    this.saveEnv();
    return { status: 'OTP_SENT', message: `OTP sent to ${mobileNumber}` };
  }

  async verifyOtp(mobileNumber, otp) {
    const response = await axios.post(`${this.baseURL}/api/auth/login/`, {
      mobile_number: mobileNumber,
      otp: otp
    }, {
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'okhttp/5.1.0' }
    });
    const data = response.data?.data;
    if (!data?.access_token) {
      throw new Error(response.data?.message || 'OTP verification failed');
    }
    this.env.ACCESS_TOKEN = data.access_token;
    this.env.REFRESH_TOKEN = data.refresh_token;
    this.env.MOBILE_NUMBER = mobileNumber;
    this.saveEnv();
    return { status: 'AUTHENTICATED', message: 'Login successful' };
  }

  async refreshAccessToken() {
    if (!this.env.REFRESH_TOKEN) {
      throw new Error('AUTH_REQUIRED: No refresh token. Use request_otp and verify_otp to authenticate.');
    }
    try {
      const response = await axios.post(`${this.baseURL}/api/auth/generate-tokens/`, {
        refresh_token: this.env.REFRESH_TOKEN
      }, {
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'okhttp/5.1.0',
          'Authorization': `Bearer ${this.env.ACCESS_TOKEN}`
        }
      });
      const data = response.data?.data;
      if (!data?.access_token) throw new Error('Token refresh returned empty access token');
      this.env.ACCESS_TOKEN = data.access_token;
      if (data.refresh_token) this.env.REFRESH_TOKEN = data.refresh_token;
      this.saveEnv();
      return this.env.ACCESS_TOKEN;
    } catch (error) {
      // If refresh itself fails with 401/403, tokens are fully expired
      if ([401, 403].includes(error.response?.status)) {
        this.env.ACCESS_TOKEN = '';
        this.env.REFRESH_TOKEN = '';
        this.saveEnv();
        throw new Error('AUTH_REQUIRED: Session expired. Use request_otp and verify_otp to re-authenticate.');
      }
      throw error;
    }
  }

  async request(config) {
    // If no tokens at all, require auth
    if (!this.env.ACCESS_TOKEN && !this.env.REFRESH_TOKEN) {
      throw new Error('AUTH_REQUIRED: Not authenticated. Use request_otp to send an OTP, then verify_otp to log in.');
    }
    // If no access token but have refresh token, try to refresh first
    if (!this.env.ACCESS_TOKEN && this.env.REFRESH_TOKEN) {
      await this.refreshAccessToken();
    }
    const execute = (token) => axios({
      ...config,
      baseURL: this.baseURL,
      headers: {
        ...config.headers,
        'Authorization': `Bearer ${token}`,
        'User-Agent': 'okhttp/5.1.0',
        'Accept': 'application/json, text/plain, */*'
      }
    });
    try {
      return await execute(this.env.ACCESS_TOKEN);
    } catch (error) {
      if ([401, 403].includes(error.response?.status) && this.env.REFRESH_TOKEN) {
        return await execute(await this.refreshAccessToken());
      }
      throw error;
    }
  }

  async get(url, params = {}) {
    const response = await this.request({ method: 'GET', url, params });
    return response.data.data;
  }

  // ── Profile & Access ──────────────────────────────────────────────

  async getProfile() {
    return this.get('/api/residents/profile/');
  }

  async getFlatAccess() {
    return this.get('/api/flat-access/');
  }

  async getOccupancyDetail(flatOccupancyId) {
    return this.get(`/api/flat-occupancies/${flatOccupancyId}/`);
  }

  // ── Flats ─────────────────────────────────────────────────────────

  async getFlats(page = 1, items = 50) {
    return this.get('/api/v1/flats/', { page, items });
  }

  async getFlatsByOccupancy(flatOccupancyId, page = 1, items = 50) {
    return this.get('/api/flats/', { flat_occupancy_id: flatOccupancyId, page, items });
  }

  async getFlatsByResidentIds(residentIds, requestedProjectId) {
    return this.get('/api/resident/flats/', { resident_ids: residentIds, requested_project_id: requestedProjectId });
  }

  // ── Visitors & Gate ───────────────────────────────────────────────

  async getVisitorApprovals(flatId, date, status = 'active', page = 1, items = 80) {
    return this.get('/api/approvals/', { flat_id: flatId, date, status, page, items });
  }

  async getApprovalsCount(flatId, month, year) {
    return this.get('/api/approvals-count/', { flat_id: flatId, month, year });
  }

  async getExitPasses(flatId, status = 'active', page = 1, items = 50) {
    return this.get('/api/exit-pass/', { flat_id: flatId, status, page, items });
  }

  async getEntryStats(rangeType = 'MONTHLY') {
    return this.get('/api/v1/entry-stats/', { range_type: rangeType });
  }

  async getVisitorCompanies(visitorCategoryId, page = 1, items = 50) {
    return this.get('/api/visitor-companies/', { visitor_category_id: visitorCategoryId, page, items });
  }

  // ── Staff & Services ─────────────────────────────────────────────

  async getServiceStaffs(flatId, page = 1, items = 50, sort = 'name') {
    return this.get('/api/service-staffs/', { flat_id: flatId, page, items, sort });
  }

  async getStaffBookings(flatId, page = 1, items = 50) {
    return this.get('/api/service-staff-bookings/', { flat_id: flatId, page, items });
  }

  async getServiceTypes(page = 1, items = 50) {
    return this.get('/api/service-types/', { page, items });
  }

  // ── Vehicles ──────────────────────────────────────────────────────

  async getResidentVehicles(flatId, vehicleType, page = 1, items = 50) {
    const params = { flat_id: flatId, page, items };
    if (vehicleType) params.vehicle_type = vehicleType;
    return this.get('/api/resident-vehicles/', params);
  }

  async searchVehicles(search, page = 1, items = 50) {
    return this.get('/api/vehicles/search/', { search, page, items });
  }

  async getVehicleBrands(page = 1, items = 50) {
    return this.get('/api/vehicle-brands/', { page, items });
  }

  // ── Issues & Helpdesk ─────────────────────────────────────────────

  async getIssues(status = 'IN_PROGRESS,REOPENED', statsType = 'TODAY', page = 1, items = 50) {
    return this.get('/api/issues/', { status, stats_type: statsType, page, items });
  }

  async getIssueCategories(flatId, page = 1, items = 50) {
    return this.get('/api/issue-categories/', { flat_id: flatId, page, items });
  }

  async getIssueStats(rangeType = 'MONTHLY') {
    return this.get('/api/v1/issue-stats/', { range_type: rangeType });
  }

  // ── Amenities ─────────────────────────────────────────────────────

  async getBookedSlots(flatId, status = 'UPCOMING', page = 1, items = 50) {
    return this.get('/api/v2/amenity-booked-slots/', { flat_id: flatId, status, page, items });
  }

  async getBookingStats(rangeType = 'MONTHLY') {
    return this.get('/api/v1/amenity-booking-stats/', { range_type: rangeType });
  }

  // ── Community & Communication ─────────────────────────────────────

  async getAnnouncements(flatId, page = 1, items = 20) {
    return this.get('/api/announcements/', { flat_id: flatId, page, items });
  }

  async getFeeds(page = 1, items = 20) {
    return this.get('/api/feeds/', { page, items });
  }

  async getBanners(flatId, page = 1, items = 20) {
    return this.get('/api/banners/', { flat_id: flatId, page, items });
  }

  async getCampaigns(page = 1, items = 20) {
    return this.get('/api/campaigns/', { page, items });
  }

  async getRwaMembers(requestedProjectId, page = 1, items = 50) {
    return this.get('/api/rwa-members/', { requested_project_id: requestedProjectId, page, items });
  }

  // ── Buggy Service ─────────────────────────────────────────────────

  async getBuggyStops(flatId, page = 1, items = 50) {
    return this.get('/api/buggy-stops/', { flat_id: flatId, page, items });
  }

  async getBuggyActivity(flatId, page = 1, items = 50) {
    return this.get('/api/flat-residents/buggy-activity/', { flat_id: flatId, page, items });
  }

  // ── Chat (CometChat) ─────────────────────────────────────────────

  async getChatResidents(requestedProjectId, flatId, page = 1, items = 50) {
    return this.get('/api/v1/cometchat/residents/', { requested_project_id: requestedProjectId, flat_id: flatId, page, items });
  }

  async getChatWings(towerId, page = 1, items = 50) {
    return this.get('/api/v1/cometchat/wings/', { tower_id: towerId, page, items });
  }

  async getChatFlatResidents(floorId, page = 1, items = 50) {
    return this.get('/api/cometchat/flat-residents/', { floor_id: floorId, page, items });
  }

  // ── Infrastructure ────────────────────────────────────────────────

  async getTowers(projectId, page = 1, items = 50) {
    return this.get('/api/towers/', { project_id: projectId, page, items });
  }

  async getModuleAccess() {
    return this.get('/api/project-module-access/');
  }

  async getExternalServices(page = 1, items = 50) {
    return this.get('/api/project-external-services/', { page, items });
  }

  async getLanguages(page = 1, items = 50) {
    return this.get('/api/languages/', { page, items });
  }

  // ── Finance & Billing ─────────────────────────────────────────────

  async getLedger(startDate, endDate, page = 1, items = 50) {
    return this.get('/api/ledger/', { start_date: startDate, end_date: endDate, page, items });
  }

  async getInvoiceStats() {
    return this.get('/api/flat/invoice-stats/');
  }

  async getDemandnoteRequests(status, page = 1, items = 50) {
    const params = { page, items };
    if (status) params.status = status;
    return this.get('/api/resident-demandnote-requests/', params);
  }

  async getPaymentConfig() {
    return this.get('/api/payments/config/');
  }

  // ── Notifications & Delivery ──────────────────────────────────────

  async getNotificationsCount(flatId) {
    return this.get('/api/resident-notifications/count/', { flat_id: flatId });
  }

  async getDeliveryPreferences() {
    return this.get('/api/delivery/preferences/');
  }
}

module.exports = new BelongClient();
