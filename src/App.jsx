import React, { useState, useEffect, useRef } from 'react';
import initSqlJs from 'sql.js';
import pako from 'pako';
import { 
  Search, Database, RefreshCw, BarChart2, CheckCircle, AlertTriangle, 
  Layers, Package, Check, X, Info, ChevronLeft, ChevronRight, FileText
} from 'lucide-react';

function App() {
  // Database state
  const [db, setDb] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState('');
  const [error, setError] = useState(null);
  const [metaInfo, setMetaInfo] = useState(null);

  // App Tabs: 'dashboard' | 'joints' | 'packages' | 'systems'
  const [activeTab, setActiveTab] = useState('dashboard');

  // KPI Dashboard data
  const [kpiData, setKpiData] = useState({
    totalJoints: 0,
    totalDiaInch: 0,
    visualAcc: 0,
    repairRate: 0,
  });

  // NDT Overview data
  const [ndtStats, setNdtStats] = useState({
    RT: { req: 0, done: 0, backlog: 0 },
    PAUT: { req: 0, done: 0, backlog: 0 },
    MT: { req: 0, done: 0, backlog: 0 },
    PT: { req: 0, done: 0, backlog: 0 },
    PWHT: { req: 0, done: 0, backlog: 0 },
    Hardness: { req: 0, done: 0, backlog: 0 },
  });

  // Tab 1: Joints Tab Filter and Pagination
  const [jointSearch, setJointSearch] = useState('');
  const [jointFilters, setJointFilters] = useState({
    system: '',
    line: '',
    spool: '',
    drawing: '',
    testPackage: '',
    visualAcc: '',
  });
  const [jointList, setJointList] = useState([]);
  const [jointPage, setJointPage] = useState(1);
  const [jointTotalCount, setJointTotalCount] = useState(0);
  const jointsPerPage = 50;

  // Tab 2: Test Packages Filter and Pagination
  const [packageSearch, setPackageSearch] = useState('');
  const [packageFilters, setPackageFilters] = useState({
    system: '',
    cold: '', // '', 'yes', 'no'
  });
  const [packageList, setPackageList] = useState([]);
  const [packagePage, setPackagePage] = useState(1);
  const [packageTotalCount, setPackageTotalCount] = useState(0);
  const packagesPerPage = 25;

  // Tab 3: System Progress
  const [systemList, setSystemList] = useState([]);

  // Database helper: convert SQLite query results to list of objects
  const queryToObjects = (dbInstance, sql, params = []) => {
    try {
      const stmt = dbInstance.prepare(sql);
      stmt.bind(params);
      const results = [];
      while (stmt.step()) {
        results.push(stmt.getAsObject());
      }
      stmt.free();
      return results;
    } catch (err) {
      console.error("SQL Error:", err, "Query:", sql, "Params:", params);
      return [];
    }
  };

  // Load and initialize SQLite database from public folder
  useEffect(() => {
    const initDatabase = async () => {
      try {
        setLoading(true);
        setError(null);
        
        setLoadingProgress('Đang tải tệp tin cơ sở dữ liệu (5.5 MB)...');
        // Fetch compressed database
        const response = await fetch('/piping_data.db.gz');
        if (!response.ok) {
          throw new Error('Không thể tải tệp tin piping_data.db.gz. Hãy đảm bảo bạn đã chạy tool đồng bộ hoặc đặt file trong thư mục public.');
        }
        
        setLoadingProgress('Tải hoàn tất. Đang giải nén dữ liệu (Gzip)...');
        const arrayBuffer = await response.arrayBuffer();
        const decompressedArray = pako.ungzip(new Uint8Array(arrayBuffer));
        
        setLoadingProgress('Đang khởi tạo SQLite WebAssembly engine...');
        const SQL = await initSqlJs({
          locateFile: file => `/${file}`
        });
        
        setLoadingProgress('Đang nạp cơ sở dữ liệu vào RAM...');
        const dbInstance = new SQL.Database(decompressedArray);
        setDb(dbInstance);
        
        // Fetch metadata
        const meta = queryToObjects(dbInstance, "SELECT * FROM sync_meta LIMIT 1");
        if (meta && meta.length > 0) {
          setMetaInfo(meta[0]);
        }
        
        setLoadingProgress('Database đã sẵn sàng!');
        setLoading(false);
      } catch (err) {
        console.error(err);
        setError(err.message);
        setLoading(false);
      }
    };
    
    initDatabase();
  }, []);

  // Compute metrics and dashboard stats once DB is ready
  useEffect(() => {
    if (!db) return;
    
    // 1. KPI Stats
    const totalJointsRes = queryToObjects(db, "SELECT COUNT(*) as count FROM piping_data");
    const totalJoints = totalJointsRes[0]?.count || 0;
    
    const totalDiaInchRes = queryToObjects(
      db, 
      "SELECT SUM(COALESCE(dia_in, CAST(size AS REAL))) as sum FROM piping_data"
    );
    const totalDiaInch = totalDiaInchRes[0]?.sum || 0;
    
    const visualAccRes = queryToObjects(db, "SELECT COUNT(*) as count FROM piping_data WHERE UPPER(visual_acc) = 'ACC'");
    const visualAcc = visualAccRes[0]?.count || 0;

    // Repairs
    const repairsRes = queryToObjects(
      db,
      "SELECT COUNT(*) as count FROM piping_data WHERE UPPER(rt_result) = 'REJ' OR UPPER(paut_result) = 'REJ' OR UPPER(mt_result) = 'REJ' OR UPPER(pt_result) = 'REJ'"
    );
    const repairs = repairsRes[0]?.count || 0;
    
    // NDT Scope
    const ndtScopeRes = queryToObjects(
      db,
      "SELECT COUNT(*) as count FROM piping_data WHERE UPPER(rt_result) IN ('ACC','REJ') OR UPPER(paut_result) IN ('ACC','REJ') OR UPPER(mt_result) IN ('ACC','REJ') OR UPPER(pt_result) IN ('ACC','REJ')"
    );
    const ndtScope = ndtScopeRes[0]?.count || 0;
    
    const repairRate = ndtScope > 0 ? (repairs / ndtScope) * 100 : 0;
    
    setKpiData({
      totalJoints,
      totalDiaInch,
      visualAcc,
      repairRate
    });

    // 2. NDT Overview Stats from testpack_summary (aggregated)
    const ndtSums = queryToObjects(
      db,
      `SELECT 
        SUM(COALESCE(rt_req, 0)) as rt_req, SUM(COALESCE(rt_done, 0)) as rt_done,
        SUM(COALESCE(paut_req, 0)) as paut_req, SUM(COALESCE(paut_done, 0)) as paut_done,
        SUM(COALESCE(mt_req, 0)) as mt_req, SUM(COALESCE(mt_done, 0)) as mt_done,
        SUM(COALESCE(pt_req, 0)) as pt_req, SUM(COALESCE(pt_done, 0)) as pt_done,
        SUM(COALESCE(pwht_req, 0)) as pwht_req, SUM(COALESCE(pwht_done, 0)) as pwht_done,
        SUM(COALESCE(hardness_req, 0)) as hardness_req, SUM(COALESCE(hardness_done, 0)) as hardness_done
       FROM testpack_summary`
    );
    
    if (ndtSums && ndtSums.length > 0) {
      const s = ndtSums[0];
      setNdtStats({
        RT: { req: s.rt_req, done: s.rt_done, backlog: Math.max(0, s.rt_req - s.rt_done) },
        PAUT: { req: s.paut_req, done: s.paut_done, backlog: Math.max(0, s.paut_req - s.paut_done) },
        MT: { req: s.mt_req, done: s.mt_done, backlog: Math.max(0, s.mt_req - s.mt_done) },
        PT: { req: s.pt_req, done: s.pt_done, backlog: Math.max(0, s.pt_req - s.pt_done) },
        PWHT: { req: s.pwht_req, done: s.pwht_done, backlog: Math.max(0, s.pwht_req - s.pwht_done) },
        Hardness: { req: s.hardness_req, done: s.hardness_done, backlog: Math.max(0, s.hardness_req - s.hardness_done) },
      });
    }

    // Load initial views
    refreshJointsList();
    refreshPackagesList();
    refreshSystemsList();
  }, [db]);

  // Query joint list when search/filters/page changes
  const refreshJointsList = () => {
    if (!db) return;
    
    let whereClause = "WHERE 1=1";
    let params = [];
    
    if (jointSearch) {
      whereClause += " AND (joint_no LIKE ? OR line LIKE ? OR spool_no LIKE ? OR drawing_no LIKE ?)";
      const term = `%${jointSearch}%`;
      params.push(term, term, term, term);
    }
    
    if (jointFilters.system) {
      whereClause += " AND system LIKE ?";
      params.push(`%${jointFilters.system}%`);
    }
    if (jointFilters.line) {
      whereClause += " AND line LIKE ?";
      params.push(`%${jointFilters.line}%`);
    }
    if (jointFilters.spool) {
      whereClause += " AND spool_no LIKE ?";
      params.push(`%${jointFilters.spool}%`);
    }
    if (jointFilters.drawing) {
      whereClause += " AND drawing_no LIKE ?";
      params.push(`%${jointFilters.drawing}%`);
    }
    if (jointFilters.testPackage) {
      whereClause += " AND test_package_no LIKE ?";
      params.push(`%${jointFilters.testPackage}%`);
    }
    if (jointFilters.visualAcc) {
      whereClause += " AND UPPER(visual_acc) = ?";
      params.push(jointFilters.visualAcc.toUpperCase());
    }

    // Count query
    const countSql = `SELECT COUNT(*) as count FROM piping_data ${whereClause}`;
    const countRes = queryToObjects(db, countSql, params);
    const totalCount = countRes[0]?.count || 0;
    setJointTotalCount(totalCount);

    // Limit offset query
    const offset = (jointPage - 1) * jointsPerPage;
    const listSql = `
      SELECT id, system, test_package_no, line, drawing_no, spool_no, joint_no, 
             size, thick, material, weld_type, welding_completed_date, visual_acc,
             rt_result, paut_result, mt_result, pt_result, pwht_result
      FROM piping_data 
      ${whereClause} 
      ORDER BY system ASC, line ASC, joint_no ASC
      LIMIT ? OFFSET ?
    `;
    const listParams = [...params, jointsPerPage, offset];
    const list = queryToObjects(db, listSql, listParams);
    setJointList(list);
  };

  // Trigger joints query on state updates
  useEffect(() => {
    refreshJointsList();
  }, [jointPage]);

  // Query packages list when search/filters/page changes
  const refreshPackagesList = () => {
    if (!db) return;
    
    let whereClause = "WHERE 1=1";
    let params = [];
    
    if (packageSearch) {
      whereClause += " AND test_package_no LIKE ?";
      params.push(`%${packageSearch}%`);
    }
    
    if (packageFilters.system) {
      whereClause += " AND system LIKE ?";
      params.push(`%${packageFilters.system}%`);
    }
    
    if (packageFilters.cold) {
      if (packageFilters.cold === 'yes') {
        whereClause += " AND (cold = 1 OR cold = 'true')";
      } else {
        whereClause += " AND (cold = 0 OR cold = 'false' OR cold IS NULL)";
      }
    }

    // Count
    const countSql = `SELECT COUNT(*) as count FROM testpack_summary ${whereClause}`;
    const countRes = queryToObjects(db, countSql, params);
    const totalCount = countRes[0]?.count || 0;
    setPackageTotalCount(totalCount);

    // List
    const offset = (packagePage - 1) * packagesPerPage;
    const listSql = `
      SELECT system, test_package_no, total_joints, spools_count, weld_done,
             rt_req, rt_done, paut_req, paut_done, mt_req, mt_done, pt_req, pt_done,
             pmi_req, pmi_done, pwht_req, pwht_done, cold
      FROM testpack_summary
      ${whereClause}
      ORDER BY test_package_no ASC
      LIMIT ? OFFSET ?
    `;
    const listParams = [...params, packagesPerPage, offset];
    const list = queryToObjects(db, listSql, listParams);
    setPackageList(list);
  };

  // Trigger packages query on state updates
  useEffect(() => {
    refreshPackagesList();
  }, [packagePage]);

  // Query system progress
  const refreshSystemsList = () => {
    if (!db) return;
    const sql = `
      SELECT system, 
             COUNT(*) as total_joints, 
             SUM(CASE WHEN UPPER(visual_acc) = 'ACC' THEN 1 ELSE 0 END) as weld_done,
             SUM(CASE WHEN rt_result='ACC' OR paut_result='ACC' THEN 1 ELSE 0 END) as ndt_done,
             SUM(CASE WHEN rt_result='REJ' OR paut_result='REJ' THEN 1 ELSE 0 END) as ndt_repairs
      FROM piping_data
      WHERE system IS NOT NULL AND system <> ''
      GROUP BY system
      ORDER BY total_joints DESC
    `;
    const list = queryToObjects(db, sql);
    setSystemList(list);
  };

  // Run searches
  const handleJointsSearchSubmit = (e) => {
    e.preventDefault();
    setJointPage(1);
    refreshJointsList();
  };

  const handlePackagesSearchSubmit = (e) => {
    e.preventDefault();
    setPackagePage(1);
    refreshPackagesList();
  };

  const clearJointFilters = () => {
    setJointSearch('');
    setJointFilters({
      system: '',
      line: '',
      spool: '',
      drawing: '',
      testPackage: '',
      visualAcc: '',
    });
    setJointPage(1);
    setTimeout(refreshJointsList, 50);
  };

  const clearPackageFilters = () => {
    setPackageSearch('');
    setPackageFilters({
      system: '',
      cold: '',
    });
    setPackagePage(1);
    setTimeout(refreshPackagesList, 50);
  };

  // Format date helper
  const formatDateString = (dt) => {
    if (!dt) return '-';
    return dt;
  };

  // Render visual status badge helper
  const getStatusBadge = (res) => {
    const clean = res ? res.trim().toUpperCase() : '';
    if (clean === 'ACC' || clean === 'OK' || clean === 'DONE') {
      return <span className="status-badge acc">ACC</span>;
    }
    if (clean === 'REJ' || clean === 'FAIL') {
      return <span className="status-badge rej">REJ</span>;
    }
    if (clean === 'RS') {
      return <span className="status-badge rs">RS</span>;
    }
    return <span className="status-badge pending">-</span>;
  };

  if (loading) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="brand-section">
            <Database size={28} className="logo-icon" />
            <div>
              <h1 className="brand-title">BLOCK B PIPING</h1>
              <p className="brand-subtitle">Inspector Portal</p>
            </div>
          </div>
          <div className="db-status-badge">
            <div className="status-dot loading"></div>
            <span>Đang nạp database...</span>
          </div>
        </header>
        <main className="app-main">
          <div className="loading-screen">
            <div className="spinner-ring">
              <div className="spinner-outer"></div>
              <div className="spinner-inner"></div>
            </div>
            <div className="loading-text">{loadingProgress}</div>
            <div className="loading-subtext">
              Dữ liệu gồm 98k piping joints đang được giải nén và nạp trực tiếp vào RAM thiết bị của bạn để truy vấn tức thì không độ trễ.
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="brand-section">
            <Database size={28} className="logo-icon" />
            <div>
              <h1 className="brand-title">BLOCK B PIPING</h1>
              <p className="brand-subtitle">Inspector Portal</p>
            </div>
          </div>
          <div className="db-status-badge">
            <div className="status-dot error"></div>
            <span>Lỗi cơ sở dữ liệu</span>
          </div>
        </header>
        <main className="app-main">
          <div className="loading-screen" style={{ color: 'var(--danger)' }}>
            <AlertTriangle size={64} style={{ filter: 'drop-shadow(0 0 10px rgba(239, 68, 68, 0.5))' }} />
            <div className="loading-text">Gặp Lỗi Khi Tải Database!</div>
            <div className="loading-subtext" style={{ color: 'var(--text-primary)', backgroundColor: 'var(--bg-secondary)', padding: '20px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              {error}
              <br /><br />
              <strong>Cách xử lý:</strong> Hãy chắc chắn bạn đã copy file <code>piping_data.db.gz</code> vào thư mục <code>public/</code> của dự án web, hoặc chạy đồng bộ từ desktop sync tool để cập nhật file.
            </div>
            <button className="search-button" onClick={() => window.location.reload()} style={{ backgroundColor: 'var(--border)' }}>
              <RefreshCw size={16} /> Thử tải lại
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* App Header */}
      <header className="app-header">
        <div className="brand-section">
          <Database size={28} className="logo-icon" />
          <div>
            <h1 className="brand-title">BLOCK B PIPING</h1>
            <p className="brand-subtitle">Inspector Portal</p>
          </div>
        </div>
        <div className="db-status-badge">
          <div className="status-dot"></div>
          <span>
            {metaInfo ? (
              `PMS: ${metaInfo.excel_filename || 'Excel'} (${metaInfo.excel_file_created_at || 'Mới nhất'})`
            ) : (
              'Database Live'
            )}
          </span>
        </div>
      </header>

      {/* Main Container */}
      <main className="app-main">
        {/* KPI Dashboard Row */}
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-icon-container">
              <Layers size={22} />
            </div>
            <div className="kpi-info">
              <span className="kpi-title">Tổng số joints</span>
              <span className="kpi-value">{kpiData.totalJoints.toLocaleString()}</span>
            </div>
          </div>
          <div className="kpi-card info">
            <div className="kpi-icon-container">
              <BarChart2 size={22} />
            </div>
            <div className="kpi-info">
              <span className="kpi-title">Dia-inch tổng</span>
              <span className="kpi-value">{Math.round(kpiData.totalDiaInch).toLocaleString()}"</span>
            </div>
          </div>
          <div className="kpi-card acc">
            <div className="kpi-icon-container" style={{ color: 'var(--accent)', backgroundColor: 'var(--accent-glow)' }}>
              <CheckCircle size={22} />
            </div>
            <div className="kpi-info">
              <span className="kpi-title">Đã hàn (Visual ACC)</span>
              <span className="kpi-value">{kpiData.visualAcc.toLocaleString()}</span>
            </div>
          </div>
          <div className="kpi-card danger">
            <div className="kpi-icon-container">
              <AlertTriangle size={22} />
            </div>
            <div className="kpi-info">
              <span className="kpi-title">Tỷ lệ sửa lỗi NDT</span>
              <span className="kpi-value">{kpiData.repairRate.toFixed(2)}%</span>
            </div>
          </div>
        </div>

        {/* Tab Selection */}
        <div className="tabs-container">
          <button 
            className={`tab-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            <BarChart2 size={18} />
            <span>Dashboard & NDT</span>
          </button>
          <button 
            className={`tab-btn ${activeTab === 'joints' ? 'active' : ''}`}
            onClick={() => setActiveTab('joints')}
          >
            <Layers size={18} />
            <span>Danh sách Joints ({jointTotalCount.toLocaleString()})</span>
          </button>
          <button 
            className={`tab-btn ${activeTab === 'packages' ? 'active' : ''}`}
            onClick={() => setActiveTab('packages')}
          >
            <Package size={18} />
            <span>Test Packages ({packageTotalCount.toLocaleString()})</span>
          </button>
          <button 
            className={`tab-btn ${activeTab === 'systems' ? 'active' : ''}`}
            onClick={() => setActiveTab('systems')}
          >
            <Layers size={18} />
            <span>Tiến độ Hệ thống</span>
          </button>
        </div>

        {/* Tab 1: Dashboard and NDT Summary */}
        {activeTab === 'dashboard' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>TIẾN ĐỘ KIỂM TRA KHÔNG PHÁ HỦY (NDT SUMMARY)</h2>
            <div className="ndt-summary-grid">
              {Object.entries(ndtStats).map(([method, stats]) => {
                const progressPct = stats.req > 0 ? (stats.done / stats.req) * 100 : 0;
                return (
                  <div className="ndt-card" key={method}>
                    <div className="ndt-card-header">
                      <span className="ndt-name">{method}</span>
                      <span className="text-accent-custom">{progressPct.toFixed(1)}%</span>
                    </div>
                    <div className="progress-bar-container">
                      <div className="progress-bar-fill" style={{ width: `${progressPct}%` }}></div>
                    </div>
                    <div className="ndt-card-body">
                      <div className="ndt-stat-row">
                        <span className="ndt-stat-label">Yêu cầu (Scope)</span>
                        <span className="ndt-stat-value">{stats.req.toLocaleString()} joints</span>
                      </div>
                      <div className="ndt-stat-row">
                        <span className="ndt-stat-label">Hoàn thành (Done)</span>
                        <span className="ndt-stat-value text-accent-custom">{stats.done.toLocaleString()}</span>
                      </div>
                      <div className="ndt-stat-row">
                        <span className="ndt-stat-label">Tồn đọng (Backlog)</span>
                        <span className={`ndt-stat-value ${stats.backlog > 0 ? 'text-danger-custom' : ''}`}>
                          {stats.backlog.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            
            <div className="table-card">
              <div className="table-header-row">
                <span className="table-title">Ý nghĩa Thống kê</span>
              </div>
              <div style={{ padding: '20px', fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                <p>💡 <strong>Ghi chú dự án:</strong> Cơ sở dữ liệu này được đồng bộ trực tiếp từ file dữ liệu Fabrication QC của phòng dự án và NDT Tracking Sheet trên Google Drive.</p>
                <p>Các chỉ số NDT (RT, PAUT, MT, PT, PWHT, Hardness) phản ánh tiến độ kiểm tra thực tế tại bãi lắp ráp. Giao diện này cung cấp khả năng tìm kiếm nhanh với SQLite WASM chạy cục bộ, giúp các kỹ sư giám sát kiểm tra tình trạng mối hàn bất kỳ nơi đâu trên công trường mà không cần máy tính cấu hình mạnh.</p>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Joints List */}
        {activeTab === 'joints' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Filter Panel */}
            <form onSubmit={handleJointsSearchSubmit} className="filter-panel">
              <div className="search-row">
                <div className="search-input-wrapper">
                  <Search size={18} className="search-icon" />
                  <input 
                    type="text" 
                    placeholder="Tìm theo mã mối hàn, số bản vẽ, số line, hoặc spool..." 
                    className="search-input"
                    value={jointSearch}
                    onChange={(e) => setJointSearch(e.target.value)}
                  />
                </div>
                <button type="submit" className="search-button">
                  Lọc kết quả
                </button>
                <button type="button" className="pagination-btn" onClick={clearJointFilters}>
                  Xóa lọc
                </button>
              </div>
              
              <div className="filters-grid">
                <div className="filter-group">
                  <span className="filter-label">Hệ thống (System)</span>
                  <input 
                    type="text" 
                    placeholder="Ví dụ: AV, BG..." 
                    className="filter-select"
                    value={jointFilters.system}
                    onChange={(e) => setJointFilters({ ...jointFilters, system: e.target.value })}
                  />
                </div>
                <div className="filter-group">
                  <span className="filter-label">Đường ống (Line No.)</span>
                  <input 
                    type="text" 
                    placeholder="Ví dụ: 12-01-GL..." 
                    className="filter-select"
                    value={jointFilters.line}
                    onChange={(e) => setJointFilters({ ...jointFilters, line: e.target.value })}
                  />
                </div>
                <div className="filter-group">
                  <span className="filter-label">Drawing No.</span>
                  <input 
                    type="text" 
                    placeholder="Ví dụ: CPPT..." 
                    className="filter-select"
                    value={jointFilters.drawing}
                    onChange={(e) => setJointFilters({ ...jointFilters, drawing: e.target.value })}
                  />
                </div>
                <div className="filter-group">
                  <span className="filter-label">Test Package</span>
                  <input 
                    type="text" 
                    placeholder="Ví dụ: TP-CPPT..." 
                    className="filter-select"
                    value={jointFilters.testPackage}
                    onChange={(e) => setJointFilters({ ...jointFilters, testPackage: e.target.value })}
                  />
                </div>
                <div className="filter-group">
                  <span className="filter-label">Trạng thái Hàn</span>
                  <select 
                    className="filter-select"
                    value={jointFilters.visualAcc}
                    onChange={(e) => setJointFilters({ ...jointFilters, visualAcc: e.target.value })}
                  >
                    <option value="">Tất cả</option>
                    <option value="ACC">Đã chấp nhận (ACC)</option>
                    <option value="REJ">Lỗi (REJ)</option>
                    <option value="pending">Chưa hàn (Blank)</option>
                  </select>
                </div>
              </div>
            </form>

            {/* Joints Table */}
            <div className="table-card">
              <div className="table-header-row">
                <span className="table-title">DANH SÁCH MỐI HÀN PIPING JOINTS</span>
                <span className="pagination-info">Hiển thị {jointList.length} / {jointTotalCount.toLocaleString()} mối hàn</span>
              </div>
              
              <div className="table-scroll-container">
                {jointList.length > 0 ? (
                  <table className="custom-table">
                    <thead>
                      <tr>
                        <th>Hệ thống</th>
                        <th>Test Package</th>
                        <th>Drawing No.</th>
                        <th>Line No.</th>
                        <th>Spool No.</th>
                        <th>Mối hàn</th>
                        <th>Kích thước</th>
                        <th>Dày (Thk)</th>
                        <th>Vật liệu</th>
                        <th>Kiểu hàn</th>
                        <th>Visual (Hàn)</th>
                        <th>RT</th>
                        <th>PAUT</th>
                        <th>MT</th>
                        <th>PT</th>
                        <th>PWHT</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jointList.map((j) => (
                        <tr key={j.id}>
                          <td>{j.system || '-'}</td>
                          <td style={{ color: 'var(--accent)' }}>{j.test_package_no || '-'}</td>
                          <td title={j.drawing_no}>{j.drawing_no || '-'}</td>
                          <td title={j.line}>{j.line || '-'}</td>
                          <td>{j.spool_no || '-'}</td>
                          <td style={{ fontWeight: 'bold' }}>{j.joint_no}</td>
                          <td>{j.size || '-'}</td>
                          <td>{j.thick || '-'}</td>
                          <td>{j.material || '-'}</td>
                          <td>{j.weld_type || '-'}</td>
                          <td>{getStatusBadge(j.visual_acc)}</td>
                          <td>{getStatusBadge(j.rt_result)}</td>
                          <td>{getStatusBadge(j.paut_result)}</td>
                          <td>{getStatusBadge(j.mt_result)}</td>
                          <td>{getStatusBadge(j.pt_result)}</td>
                          <td>{getStatusBadge(j.pwht_result)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="empty-state">Không tìm thấy mối hàn nào khớp với bộ lọc.</div>
                )}
              </div>

              {/* Pagination controls */}
              {jointTotalCount > jointsPerPage && (
                <div className="pagination">
                  <span className="pagination-info">
                    Trang {jointPage} / {Math.ceil(jointTotalCount / jointsPerPage)}
                  </span>
                  <div className="pagination-controls">
                    <button 
                      className="pagination-btn"
                      disabled={jointPage === 1}
                      onClick={() => setJointPage(prev => Math.max(1, prev - 1))}
                    >
                      <ChevronLeft size={16} /> Trang trước
                    </button>
                    <button 
                      className="pagination-btn"
                      disabled={jointPage >= Math.ceil(jointTotalCount / jointsPerPage)}
                      onClick={() => setJointPage(prev => prev + 1)}
                    >
                      Trang sau <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Test Packages */}
        {activeTab === 'packages' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Filter Panel */}
            <form onSubmit={handlePackagesSearchSubmit} className="filter-panel">
              <div className="search-row">
                <div className="search-input-wrapper">
                  <Search size={18} className="search-icon" />
                  <input 
                    type="text" 
                    placeholder="Tìm theo số Test Package (ví dụ: TP-CPPT-11...)" 
                    className="search-input"
                    value={packageSearch}
                    onChange={(e) => setPackageSearch(e.target.value)}
                  />
                </div>
                <button type="submit" className="search-button">
                  Tìm kiếm
                </button>
                <button type="button" className="pagination-btn" onClick={clearPackageFilters}>
                  Xóa lọc
                </button>
              </div>

              <div className="filters-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
                <div className="filter-group">
                  <span className="filter-label">Hệ thống (System)</span>
                  <input 
                    type="text" 
                    placeholder="Ví dụ: AV, BG..." 
                    className="filter-select"
                    value={packageFilters.system}
                    onChange={(e) => setPackageFilters({ ...packageFilters, system: e.target.value })}
                  />
                </div>
                <div className="filter-group">
                  <span className="filter-label">Trạng thái Hydrotest (Cold)</span>
                  <select 
                    className="filter-select"
                    value={packageFilters.cold}
                    onChange={(e) => setPackageFilters({ ...packageFilters, cold: e.target.value })}
                  >
                    <option value="">Tất cả</option>
                    <option value="yes">Đã Hydrotest (Cold)</option>
                    <option value="no">Chưa Hydrotest (Active)</option>
                  </select>
                </div>
              </div>
            </form>

            {/* Packages Table */}
            <div className="table-card">
              <div className="table-header-row">
                <span className="table-title">QUẢN LÝ TIẾN ĐỘ THEO TEST PACKAGES (NDT AGGREGATES)</span>
                <span className="pagination-info">Hiển thị {packageList.length} / {packageTotalCount.toLocaleString()} packages</span>
              </div>
              
              <div className="table-scroll-container">
                {packageList.length > 0 ? (
                  <table className="custom-table">
                    <thead>
                      <tr>
                        <th>Hệ thống</th>
                        <th>Mã Test Package</th>
                        <th>Tổng số Joints</th>
                        <th>Số Spools</th>
                        <th>Đã Hàn (Vis)</th>
                        <th>RT (Done / Req)</th>
                        <th>PAUT (Done / Req)</th>
                        <th>MT (Done / Req)</th>
                        <th>PT (Done / Req)</th>
                        <th>PWHT (Done / Req)</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {packageList.map((p) => {
                        const weldProgressPct = p.total_joints > 0 ? (p.weld_done / p.total_joints) * 100 : 0;
                        const isCold = p.cold === 1 || p.cold === 'true';
                        return (
                          <tr key={p.test_package_no}>
                            <td>{p.system || '-'}</td>
                            <td style={{ fontWeight: 'bold', color: 'var(--accent)' }}>{p.test_package_no}</td>
                            <td style={{ textAlign: 'center' }}>{p.total_joints}</td>
                            <td style={{ textAlign: 'center' }}>{p.spools_count}</td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span>{p.weld_done}</span>
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                  ({weldProgressPct.toFixed(0)}%)
                                </span>
                              </div>
                            </td>
                            <td>{p.rt_done} / {p.rt_req}</td>
                            <td>{p.paut_done} / {p.paut_req}</td>
                            <td>{p.mt_done} / {p.mt_req}</td>
                            <td>{p.pt_done} / {p.pt_req}</td>
                            <td>{p.pwht_done} / {p.pwht_req}</td>
                            <td>
                              {isCold ? (
                                <span className="status-badge acc" style={{ fontSize: '0.7rem' }}>Hydrotested</span>
                              ) : (
                                <span className="status-badge pending" style={{ fontSize: '0.7rem' }}>Active</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <div className="empty-state">Không tìm thấy test package nào khớp.</div>
                )}
              </div>

              {/* Pagination */}
              {packageTotalCount > packagesPerPage && (
                <div className="pagination">
                  <span className="pagination-info">
                    Trang {packagePage} / {Math.ceil(packageTotalCount / packagesPerPage)}
                  </span>
                  <div className="pagination-controls">
                    <button 
                      className="pagination-btn"
                      disabled={packagePage === 1}
                      onClick={() => setPackagePage(prev => Math.max(1, prev - 1))}
                    >
                      <ChevronLeft size={16} /> Trang trước
                    </button>
                    <button 
                      className="pagination-btn"
                      disabled={packagePage >= Math.ceil(packageTotalCount / packagesPerPage)}
                      onClick={() => setPackagePage(prev => prev + 1)}
                    >
                      Trang sau <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: System progress */}
        {activeTab === 'systems' && (
          <div className="table-card">
            <div className="table-header-row">
              <span className="table-title">TIẾN ĐỘ HOÀN THÀNH THEO HỆ THỐNG (SYSTEMS MONITORING)</span>
            </div>
            
            <div className="table-scroll-container">
              {systemList.length > 0 ? (
                <table className="custom-table">
                  <thead>
                    <tr>
                      <th>Hệ thống (System)</th>
                      <th>Tổng số mối hàn (Joints)</th>
                      <th>Đã hàn (Visual ACC)</th>
                      <th>Tiến độ Hàn</th>
                      <th>NDT Đạt (ACC)</th>
                      <th>NDT Sửa lỗi (REJ)</th>
                      <th>Tỷ lệ lỗi sửa NDT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {systemList.map((sys) => {
                      const weldPct = sys.total_joints > 0 ? (sys.weld_done / sys.total_joints) * 100 : 0;
                      const ndtRepairRate = (sys.ndt_done + sys.ndt_repairs) > 0 
                        ? (sys.ndt_repairs / (sys.ndt_done + sys.ndt_repairs)) * 100 
                        : 0;
                      return (
                        <tr key={sys.system}>
                          <td style={{ fontWeight: 'bold', color: 'var(--accent)', fontSize: '0.95rem' }}>
                            {sys.system}
                          </td>
                          <td>{sys.total_joints.toLocaleString()}</td>
                          <td>{sys.weld_done.toLocaleString()}</td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '160px' }}>
                              <div className="progress-bar-container" style={{ flex: 1 }}>
                                <div className="progress-bar-fill" style={{ width: `${wendPct = weldPct}%` }}></div>
                              </div>
                              <span style={{ fontWeight: 'bold' }}>{weldPct.toFixed(1)}%</span>
                            </div>
                          </td>
                          <td className="text-accent-custom">{sys.ndt_done.toLocaleString()}</td>
                          <td className={sys.ndt_repairs > 0 ? 'text-danger-custom' : ''}>
                            {sys.ndt_repairs.toLocaleString()}
                          </td>
                          <td className={ndtRepairRate > 5 ? 'text-danger-custom' : ''}>
                            {ndtRepairRate.toFixed(2)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="empty-state">Không có dữ liệu hệ thống.</div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer style={{ padding: '24px', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-secondary)', borderTop: '1px solid var(--border)', marginTop: '40px', backgroundColor: 'var(--bg-secondary)' }}>
        <p>© 2026 Block B CPP Topside Project. All rights reserved.</p>
        <p style={{ marginTop: '4px', color: 'var(--text-muted)' }}>Powered by SQLite WASM edge database engine. Zero-latency client-side analytics.</p>
      </footer>
    </div>
  );
}

export default App;
