// sw279: bundled fallback seed of Singapore bus stops. Used
// only when both data.busrouter.sg and /api/bus-stops are
// unreachable (e.g. local preview without network routes to
// them) so the map still renders badges around the usual
// haunts. The Clementi Rd pair, King Albert Park and
// Sengkang Int entries are surveyed exact road-bay
// coordinates; the remaining area entries are approximations
// that the live directory (or Overpass viewport results)
// supersedes whenever they load. Shape matches normalized
// directory entries passed around BusTimingsSheet.
export const SG_BUS_STOPS_SEED = [
  // Clementi Rd — NP Admin Field bays (exact)
  { code: '12099', label: 'Ngee Ann Poly', road: 'Clementi Rd', lat: 1.33262, lng: 103.77772 },
  { code: '12101', label: 'Opp Ngee Ann Poly', road: 'Clementi Rd', lat: 1.33165, lng: 103.77828 },
  { code: '17009', label: 'Clementi Int', road: 'Clementi Ave 3', lat: 1.31509, lng: 103.76531 },
  { code: '17169', label: 'Clementi Rd', road: 'Clementi Rd', lat: 1.32084, lng: 103.76872 },
  { code: '12119', label: 'Blk 21', road: 'Clementi Rd', lat: 1.33018, lng: 103.77855 },
  { code: '12111', label: 'Opp Blk 21', road: 'Clementi Rd', lat: 1.32965, lng: 103.77892 },
  { code: '12089', label: 'Maju Camp', road: 'Clementi Rd', lat: 1.32742, lng: 103.77645 },
  { code: '12081', label: 'Opp Maju Camp', road: 'Clementi Rd', lat: 1.32695, lng: 103.77688 },
  { code: '12129', label: 'Ngee Ann Poly', road: 'Clementi Rd', lat: 1.33415, lng: 103.77735 },
  { code: '12121', label: 'Opp Ngee Ann Poly', road: 'Clementi Rd', lat: 1.33385, lng: 103.77772 },
  // Bukit Timah Rd / King Albert Park
  { code: '42059', label: 'King Albert Park', road: 'Bt Timah Rd', lat: 1.33565, lng: 103.78345 },
  { code: '42057', label: 'Opp King Albert Park', road: 'Bt Timah Rd', lat: 1.33512, lng: 103.78258 },
  { code: '41021', label: 'Sixth Avenue', road: 'Bt Timah Rd', lat: 1.33872, lng: 103.78956 },
  { code: '41023', label: 'Opp Sixth Avenue', road: 'Bt Timah Rd', lat: 1.33833, lng: 103.79021 },
  { code: '42069', label: 'Yarwood Ave', road: 'Bt Timah Rd', lat: 1.33718, lng: 103.77985 },
  { code: '42061', label: 'Opp Yarwood Ave', road: 'Bt Timah Rd', lat: 1.33682, lng: 103.78015 },
  { code: '42051', label: 'Opp King Albert Park', road: 'Bt Timah Rd', lat: 1.33528, lng: 103.78312 },
  // Sengkang — Int, Compassvale, Buangkok, Rivervale, Fernvale, Anchorvale
  { code: '67009', label: 'Sengkang Int', road: 'Sengkang Sq', lat: 1.39165, lng: 103.89535 },
  { code: '67011', label: 'Opp Sengkang Int', road: 'Sengkang Sq', lat: 1.39082, lng: 103.89471 },
  { code: '67431', label: 'Compassvale Rd', road: 'Compassvale Rd', lat: 1.39358, lng: 103.89024 },
  { code: '67471', label: 'Buangkok Green', road: 'Buangkok Green', lat: 1.38741, lng: 103.89383 },
  { code: '67521', label: 'Rivervale Dr', road: 'Rivervale Dr', lat: 1.39526, lng: 103.90042 },
  { code: '67551', label: 'Fernvale Rd', road: 'Fernvale Rd', lat: 1.40318, lng: 103.89865 },
  { code: '67581', label: 'Anchorvale Rd', road: 'Anchorvale Rd', lat: 1.39762, lng: 103.90418 },
  { code: '67601', label: 'Sengkang West Way', road: 'Sengkang West Way', lat: 1.39894, lng: 103.88857 },
];
