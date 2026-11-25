
// ========================================
// ПОДКЛЮЧЕНИЕ К SUPABASE
// ========================================

const SUPABASE_URL =
    "https://zibgurbitsuezxcnyamq.supabase.co";

const SUPABASE_KEY =
    "sb_publishable_EetR8TQCJq02Xzz64HgTkg_bwQrpMgT";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);
