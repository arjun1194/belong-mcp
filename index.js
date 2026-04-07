const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError
} = require("@modelcontextprotocol/sdk/types.js");
const client = require('./client');

// ── Schema helpers ──────────────────────────────────────────────────

const obj = (properties = {}, required = []) => ({
  type: "object", properties, required
});

const num = (desc) => ({ type: "number", description: desc });
const str = (desc) => ({ type: "string", description: desc });
const strEnum = (desc, values) => ({ type: "string", description: desc, enum: values });

const FLAT_ID = num("Internal flat ID");
const PROJECT_ID = num("Internal project ID");
const PAGE = num("Page number (default: 1)");
const ITEMS = num("Items per page (default: 50)");

// ── Tool definitions ────────────────────────────────────────────────

const TOOLS = [
  // Authentication
  {
    name: "request_otp",
    description: "Send an OTP to a mobile number to start authentication. Call this first if not logged in.",
    inputSchema: obj(
      { mobile_number: str("10-digit mobile number") },
      ["mobile_number"]
    )
  },
  {
    name: "verify_otp",
    description: "Verify the OTP received on mobile to complete login. Call after request_otp.",
    inputSchema: obj(
      {
        mobile_number: str("10-digit mobile number used in request_otp"),
        otp: str("OTP received on the mobile number")
      },
      ["mobile_number", "otp"]
    )
  },
  {
    name: "check_auth_status",
    description: "Check if the user is currently authenticated. Returns auth state and mobile number if available.",
    inputSchema: obj()
  },

  // Profile & Access
  {
    name: "get_resident_profile",
    description: "Get the logged-in resident's profile: name, mobile, email, resident_id, default_flat_occupancy_id",
    inputSchema: obj()
  },
  {
    name: "get_flat_access",
    description: "Get current flat access details: buggy service status, cometchat auth, electricity meter, feature flags, and more",
    inputSchema: obj()
  },
  {
    name: "get_occupancy_detail",
    description: "Get detailed occupancy info for a flat: tower, wing, floor, project, flat number, occupancy type",
    inputSchema: obj(
      { flat_occupancy_id: num("Flat occupancy ID (from profile or list_flats)") },
      ["flat_occupancy_id"]
    )
  },

  // Flats
  {
    name: "list_flats",
    description: "List all flats associated with the current resident, with tower/wing/floor/project info",
    inputSchema: obj({ page: PAGE, items: ITEMS })
  },
  {
    name: "list_flats_by_occupancy",
    description: "List flats filtered by a specific flat_occupancy_id",
    inputSchema: obj(
      { flat_occupancy_id: num("Flat occupancy ID"), page: PAGE, items: ITEMS },
      ["flat_occupancy_id"]
    )
  },
  {
    name: "get_flats_by_resident_ids",
    description: "Look up flats for specific resident IDs within a project",
    inputSchema: obj(
      { resident_ids: str("Comma-separated resident IDs"), requested_project_id: PROJECT_ID },
      ["resident_ids", "requested_project_id"]
    )
  },

  // Visitors & Gate
  {
    name: "get_visitor_approvals",
    description: "Get visitor/guest approval entries for a flat on a given date",
    inputSchema: obj(
      {
        flat_id: FLAT_ID,
        date: str("Date in YYYY-MM-DD format"),
        status: strEnum("Approval status", ["active", "expired"]),
        page: PAGE, items: ITEMS
      },
      ["flat_id", "date"]
    )
  },
  {
    name: "get_approvals_count",
    description: "Get the count of visitor approvals for a flat in a given month",
    inputSchema: obj(
      {
        flat_id: FLAT_ID,
        month: num("Month number (1-12)"),
        year: num("Year (e.g. 2025)")
      },
      ["flat_id", "month", "year"]
    )
  },
  {
    name: "get_exit_passes",
    description: "List exit passes (material movement out of society) for a flat",
    inputSchema: obj(
      {
        flat_id: FLAT_ID,
        status: strEnum("Pass status", ["active", "expired"]),
        page: PAGE, items: ITEMS
      },
      ["flat_id"]
    )
  },
  {
    name: "get_entry_stats",
    description: "Get visitor entry statistics (approved, completed, request_approved counts)",
    inputSchema: obj({
      range_type: strEnum("Time range", ["DAILY", "WEEKLY", "MONTHLY"])
    })
  },
  {
    name: "list_visitor_companies",
    description: "List companies/brands under a visitor category (e.g. delivery services)",
    inputSchema: obj(
      { visitor_category_id: num("Visitor category ID (from approvals)"), page: PAGE, items: ITEMS },
      ["visitor_category_id"]
    )
  },

  // Staff & Services
  {
    name: "list_service_staffs",
    description: "List service staff (maids, cooks, drivers, etc.) registered for a flat",
    inputSchema: obj(
      {
        flat_id: FLAT_ID,
        sort: strEnum("Sort order", ["name", "-name"]),
        page: PAGE, items: ITEMS
      },
      ["flat_id"]
    )
  },
  {
    name: "list_service_staff_bookings",
    description: "List service staff booking schedules for a flat",
    inputSchema: obj(
      { flat_id: FLAT_ID, page: PAGE, items: ITEMS },
      ["flat_id"]
    )
  },
  {
    name: "list_service_types",
    description: "List available service types (maid, cook, driver, etc.)",
    inputSchema: obj({ page: PAGE, items: ITEMS })
  },

  // Vehicles
  {
    name: "list_resident_vehicles",
    description: "List vehicles registered to a flat",
    inputSchema: obj(
      {
        flat_id: FLAT_ID,
        vehicle_type: strEnum("Filter by vehicle type", ["TWO_WHEELER", "FOUR_WHEELER"]),
        page: PAGE, items: ITEMS
      },
      ["flat_id"]
    )
  },
  {
    name: "search_vehicles",
    description: "Search for vehicles by registration number across the society",
    inputSchema: obj(
      { search: str("Vehicle registration number or partial match"), page: PAGE, items: ITEMS },
      ["search"]
    )
  },
  {
    name: "list_vehicle_brands",
    description: "List all available vehicle brands",
    inputSchema: obj({ page: PAGE, items: ITEMS })
  },

  // Issues & Helpdesk
  {
    name: "list_maintenance_issues",
    description: "List maintenance issues/complaints raised by the resident",
    inputSchema: obj({
      status: str("Comma-separated statuses: IN_PROGRESS, REOPENED, CLOSED, etc."),
      stats_type: strEnum("Stats time range", ["TODAY", "WEEKLY", "MONTHLY"]),
      page: PAGE, items: ITEMS
    })
  },
  {
    name: "list_issue_categories",
    description: "List available issue/complaint categories for a flat (plumbing, electrical, etc.)",
    inputSchema: obj(
      { flat_id: FLAT_ID, page: PAGE, items: ITEMS },
      ["flat_id"]
    )
  },
  {
    name: "get_issue_stats",
    description: "Get issue statistics (closed, in_progress counts)",
    inputSchema: obj({
      range_type: strEnum("Time range", ["DAILY", "WEEKLY", "MONTHLY"])
    })
  },

  // Amenities
  {
    name: "list_booked_slots",
    description: "List amenity bookings (gym, pool, clubhouse, etc.) for a flat",
    inputSchema: obj(
      {
        flat_id: FLAT_ID,
        status: strEnum("Booking status", ["UPCOMING", "COMPLETED", "CANCELLED"]),
        page: PAGE, items: ITEMS
      },
      ["flat_id"]
    )
  },
  {
    name: "get_booking_stats",
    description: "Get amenity booking statistics (booked, completed, waitlisted counts)",
    inputSchema: obj({
      range_type: strEnum("Time range", ["DAILY", "WEEKLY", "MONTHLY"])
    })
  },

  // Community & Communication
  {
    name: "get_announcements",
    description: "List community announcements for a flat",
    inputSchema: obj(
      { flat_id: FLAT_ID, page: PAGE, items: ITEMS },
      ["flat_id"]
    )
  },
  {
    name: "list_community_feeds",
    description: "Get the community feed posts",
    inputSchema: obj({ page: PAGE, items: ITEMS })
  },
  {
    name: "get_banners",
    description: "Get promotional banners displayed for a flat",
    inputSchema: obj(
      { flat_id: FLAT_ID, page: PAGE, items: ITEMS },
      ["flat_id"]
    )
  },
  {
    name: "list_campaigns",
    description: "List active campaigns/promotions",
    inputSchema: obj({ page: PAGE, items: ITEMS })
  },
  {
    name: "list_rwa_members",
    description: "List RWA (Resident Welfare Association) committee members for a project",
    inputSchema: obj(
      { requested_project_id: PROJECT_ID, page: PAGE, items: ITEMS },
      ["requested_project_id"]
    )
  },

  // Buggy Service
  {
    name: "list_buggy_stops",
    description: "List buggy (golf cart) pickup/drop stops available for a flat",
    inputSchema: obj(
      { flat_id: FLAT_ID, page: PAGE, items: ITEMS },
      ["flat_id"]
    )
  },
  {
    name: "get_buggy_activity",
    description: "Get buggy ride activity/history for a flat",
    inputSchema: obj(
      { flat_id: FLAT_ID, page: PAGE, items: ITEMS },
      ["flat_id"]
    )
  },

  // Chat (CometChat)
  {
    name: "list_chat_enabled_residents",
    description: "List residents available for chat in a project",
    inputSchema: obj(
      { requested_project_id: PROJECT_ID, flat_id: FLAT_ID, page: PAGE, items: ITEMS },
      ["requested_project_id", "flat_id"]
    )
  },
  {
    name: "list_chat_wings",
    description: "List wings/sections available for chat in a tower",
    inputSchema: obj(
      { tower_id: num("Tower ID"), page: PAGE, items: ITEMS },
      ["tower_id"]
    )
  },
  {
    name: "list_chat_flat_residents",
    description: "List residents on a specific floor for chat purposes",
    inputSchema: obj(
      { floor_id: num("Floor ID"), page: PAGE, items: ITEMS },
      ["floor_id"]
    )
  },

  // Infrastructure
  {
    name: "get_towers",
    description: "List towers/buildings in a project",
    inputSchema: obj(
      { project_id: PROJECT_ID, page: PAGE, items: ITEMS },
      ["project_id"]
    )
  },
  {
    name: "get_module_access",
    description: "Get which modules/features are enabled for the current project",
    inputSchema: obj()
  },
  {
    name: "list_external_services",
    description: "List external services integrated with the project (laundry, food, etc.)",
    inputSchema: obj({ page: PAGE, items: ITEMS })
  },
  {
    name: "list_languages",
    description: "List available languages for the app",
    inputSchema: obj({ page: PAGE, items: ITEMS })
  },

  // Finance & Billing
  {
    name: "get_financial_ledger",
    description: "Get financial transaction history (maintenance bills, payments) for a date range",
    inputSchema: obj(
      {
        start_date: str("Start date YYYY-MM-DD"),
        end_date: str("End date YYYY-MM-DD"),
        page: PAGE, items: ITEMS
      },
      ["start_date", "end_date"]
    )
  },
  {
    name: "get_invoice_stats",
    description: "Get invoice summary: total unpaid, payable amounts, interest, closing balance",
    inputSchema: obj()
  },
  {
    name: "list_demandnote_requests",
    description: "List demand note requests (payment demands from management)",
    inputSchema: obj({
      status: str("Filter by status"),
      page: PAGE, items: ITEMS
    })
  },
  {
    name: "get_payment_config",
    description: "Get available payment methods (UPI, card, netbanking, wallet) and their configuration",
    inputSchema: obj()
  },

  // Notifications & Delivery
  {
    name: "get_notifications_count",
    description: "Get the count of unread notifications for a flat",
    inputSchema: obj(
      { flat_id: FLAT_ID },
      ["flat_id"]
    )
  },
  {
    name: "get_delivery_preferences",
    description: "Get delivery preferences (auto-approve deliveries setting)",
    inputSchema: obj()
  }
];

// ── Tool handler dispatch ───────────────────────────────────────────

const HANDLERS = {
  // Authentication
  request_otp: (a) => client.requestOtp(a.mobile_number),
  verify_otp: (a) => client.verifyOtp(a.mobile_number, a.otp),
  check_auth_status: () => ({
    authenticated: client.isAuthenticated,
    has_refresh_token: client.hasRefreshToken,
    mobile_number: client.env.MOBILE_NUMBER || null
  }),

  // Profile & Access
  get_resident_profile: () => client.getProfile(),
  get_flat_access: () => client.getFlatAccess(),
  get_occupancy_detail: (a) => client.getOccupancyDetail(a.flat_occupancy_id),

  // Flats
  list_flats: (a) => client.getFlats(a.page, a.items),
  list_flats_by_occupancy: (a) => client.getFlatsByOccupancy(a.flat_occupancy_id, a.page, a.items),
  get_flats_by_resident_ids: (a) => client.getFlatsByResidentIds(a.resident_ids, a.requested_project_id),

  // Visitors & Gate
  get_visitor_approvals: (a) => client.getVisitorApprovals(a.flat_id, a.date, a.status, a.page, a.items),
  get_approvals_count: (a) => client.getApprovalsCount(a.flat_id, a.month, a.year),
  get_exit_passes: (a) => client.getExitPasses(a.flat_id, a.status, a.page, a.items),
  get_entry_stats: (a) => client.getEntryStats(a.range_type),
  list_visitor_companies: (a) => client.getVisitorCompanies(a.visitor_category_id, a.page, a.items),

  // Staff & Services
  list_service_staffs: (a) => client.getServiceStaffs(a.flat_id, a.page, a.items, a.sort),
  list_service_staff_bookings: (a) => client.getStaffBookings(a.flat_id, a.page, a.items),
  list_service_types: (a) => client.getServiceTypes(a.page, a.items),

  // Vehicles
  list_resident_vehicles: (a) => client.getResidentVehicles(a.flat_id, a.vehicle_type, a.page, a.items),
  search_vehicles: (a) => client.searchVehicles(a.search, a.page, a.items),
  list_vehicle_brands: (a) => client.getVehicleBrands(a.page, a.items),

  // Issues & Helpdesk
  list_maintenance_issues: (a) => client.getIssues(a.status, a.stats_type, a.page, a.items),
  list_issue_categories: (a) => client.getIssueCategories(a.flat_id, a.page, a.items),
  get_issue_stats: (a) => client.getIssueStats(a.range_type),

  // Amenities
  list_booked_slots: (a) => client.getBookedSlots(a.flat_id, a.status, a.page, a.items),
  get_booking_stats: (a) => client.getBookingStats(a.range_type),

  // Community & Communication
  get_announcements: (a) => client.getAnnouncements(a.flat_id, a.page, a.items),
  list_community_feeds: (a) => client.getFeeds(a.page, a.items),
  get_banners: (a) => client.getBanners(a.flat_id, a.page, a.items),
  list_campaigns: (a) => client.getCampaigns(a.page, a.items),
  list_rwa_members: (a) => client.getRwaMembers(a.requested_project_id, a.page, a.items),

  // Buggy Service
  list_buggy_stops: (a) => client.getBuggyStops(a.flat_id, a.page, a.items),
  get_buggy_activity: (a) => client.getBuggyActivity(a.flat_id, a.page, a.items),

  // Chat (CometChat)
  list_chat_enabled_residents: (a) => client.getChatResidents(a.requested_project_id, a.flat_id, a.page, a.items),
  list_chat_wings: (a) => client.getChatWings(a.tower_id, a.page, a.items),
  list_chat_flat_residents: (a) => client.getChatFlatResidents(a.floor_id, a.page, a.items),

  // Infrastructure
  get_towers: (a) => client.getTowers(a.project_id, a.page, a.items),
  get_module_access: () => client.getModuleAccess(),
  list_external_services: (a) => client.getExternalServices(a.page, a.items),
  list_languages: (a) => client.getLanguages(a.page, a.items),

  // Finance & Billing
  get_financial_ledger: (a) => client.getLedger(a.start_date, a.end_date, a.page, a.items),
  get_invoice_stats: () => client.getInvoiceStats(),
  list_demandnote_requests: (a) => client.getDemandnoteRequests(a.status, a.page, a.items),
  get_payment_config: () => client.getPaymentConfig(),

  // Notifications & Delivery
  get_notifications_count: (a) => client.getNotificationsCount(a.flat_id),
  get_delivery_preferences: () => client.getDeliveryPreferences()
};

// ── Server ──────────────────────────────────────────────────────────

class BelongMcpServer {
  constructor() {
    this.server = new Server(
      { name: "belong-resident-mcp", version: "2.0.0" },
      { capabilities: { tools: {} } }
    );
    this.setupHandlers();
    this.server.onerror = (error) => console.error("[MCP Error]", error);
  }

  setupHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args = {} } = request.params;
      const handler = HANDLERS[name];
      if (!handler) {
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
      }
      try {
        const result = await handler(args);
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return {
          content: [{ type: "text", text: `Error: ${error.message}` }],
          isError: true
        };
      }
    });
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("Belong MCP Server running on stdio");
  }
}

new BelongMcpServer().run().catch(console.error);
