import { useState, useEffect, useRef } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';
import './App.css';

// Use the same host as the frontend, but port 3001 for backend
const getBackendUrl = () => {
  const hostname = window.location.hostname;
  return `http://${hostname}:3001`;
};

const getWsUrl = () => {
  const hostname = window.location.hostname;
  return `ws://${hostname}:3001`;
};

const API_BASE = getBackendUrl();
const WS_URL = getWsUrl();

function App() {
  const [view, setView] = useState('connect');
  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [sftpFiles, setSftpFiles] = useState([]);
  const [currentPath, setCurrentPath] = useState('/');
  const [fileContent, setFileContent] = useState('');
  const [viewingFile, setViewingFile] = useState(null);
  const [editingSessionId, setEditingSessionId] = useState(null);

  // Connection form state
  const [connData, setConnData] = useState({
    name: '',
    host: '',
    port: '22',
    username: '',
    password: '',
    privateKey: ''
  });

  const terminalRef = useRef(null);
  const terminalInstance = useRef(null);
  const wsRef = useRef(null);
  const fitAddonRef = useRef(null);

  useEffect(() => {
    loadSessions();
    initTerminal();
    return () => {
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  // Open terminal when view changes to terminal and ref is available
  useEffect(() => {
    if (view === 'terminal' && isConnected && terminalRef.current && terminalInstance.current) {
      // Check if terminal is already opened
      const textarea = terminalRef.current.querySelector('.xterm-helper-textarea');
      if (!textarea) {
        terminalInstance.current.open(terminalRef.current);
        setTimeout(() => {
          if (fitAddonRef.current) fitAddonRef.current.fit();
        }, 100);
      }
    }
  }, [view, isConnected]);

  const loadSessions = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/sessions`);
      const data = await res.json();
      setSessions(Object.entries(data).map(([id, s]) => ({ id, ...s })));
    } catch (err) {
      console.error('Failed to load sessions:', err);
    }
  };

  const initTerminal = () => {
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      fontFamily: 'Consolas, "Courier New", monospace',
      theme: {
        background: '#1e1e1e',
        foreground: '#d4d4d4',
        cursor: '#ffffff',
        selection: '#264f78',
        black: '#000000',
        red: '#cd3131',
        green: '#0dbc79',
        yellow: '#e5e510',
        blue: '#2472c8',
        magenta: '#bc3fbc',
        cyan: '#11a8cd',
        white: '#e5e5e5',
        brightBlack: '#666666',
        brightRed: '#f14c4c',
        brightGreen: '#23d18b',
        brightYellow: '#f5f543',
        brightBlue: '#3b8eea',
        brightMagenta: '#d670d6',
        brightCyan: '#29b8db',
        brightWhite: '#ffffff',
      },
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    fitAddonRef.current = fitAddon;

    term.onData((data) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'data', data }));
      }
    });

    term.onResize(({ cols, rows }) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'resize', cols, rows }));
      }
    });

    terminalInstance.current = term;
  };

  const connect = (config) => {
    if (wsRef.current) {
      wsRef.current.close();
    }

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'connect',
        ...config
      }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        switch (msg.type) {
          case 'connected':
            setIsConnected(true);
            setView('terminal');
            break;

          case 'data':
            if (terminalInstance.current) {
              terminalInstance.current.write(msg.data);
            }
            break;

          case 'error':
            alert(`Connection error: ${msg.message}`);
            setIsConnected(false);
            break;

          case 'close':
            setIsConnected(false);
            break;
        }
      } catch (err) {
        console.error('WebSocket message error:', err);
      }
    };

    ws.onclose = () => {
      setIsConnected(false);
    };

    ws.onerror = () => {
      alert('WebSocket connection failed. Make sure the backend server is running.');
    };
  };

  const disconnect = () => {
    if (wsRef.current) {
      wsRef.current.send(JSON.stringify({ type: 'disconnect' }));
      wsRef.current.close();
    }
    setIsConnected(false);
    if (terminalInstance.current) {
      terminalInstance.current.clear();
    }
  };

  const saveSession = async () => {
    if (editingSessionId) {
      // Update existing session
      try {
        await fetch(`${API_BASE}/api/sessions/${editingSessionId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(connData)
        });
        loadSessions();
        cancelEdit();
      } catch (err) {
        alert('Failed to update session');
      }
    } else {
      // Create new session
      const id = Date.now().toString();
      try {
        await fetch(`${API_BASE}/api/sessions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, ...connData })
        });
        loadSessions();
        setConnData({ name: '', host: '', port: '22', username: '', password: '', privateKey: '' });
      } catch (err) {
        alert('Failed to save session');
      }
    }
  };

  const editSession = (session) => {
    setConnData({
      name: session.name,
      host: session.host,
      port: session.port?.toString() || '22',
      username: session.username,
      password: session.password || '',
      privateKey: session.privateKey || ''
    });
    setEditingSessionId(session.id);
  };

  const cancelEdit = () => {
    setEditingSessionId(null);
    setConnData({ name: '', host: '', port: '22', username: '', password: '', privateKey: '' });
  };

  const deleteSession = async (id) => {
    try {
      await fetch(`${API_BASE}/api/sessions/${id}`, { method: 'DELETE' });
      loadSessions();
    } catch (err) {
      alert('Failed to delete session');
    }
  };

  const loadSftpDir = async (path) => {
    const config = selectedSession || connData;
    try {
      const res = await fetch(`${API_BASE}/api/sftp/list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, path })
      });
      const data = await res.json();
      if (data.success) {
        setSftpFiles(data.files);
        setCurrentPath(path);
      } else {
        alert(data.error);
      }
    } catch (err) {
      alert('Failed to load directory: ' + err.message);
    }
  };

  const viewFile = async (filePath) => {
    const config = selectedSession || connData;
    try {
      const res = await fetch(`${API_BASE}/api/sftp/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, path: filePath })
      });
      const data = await res.text();
      setFileContent(data);
      setViewingFile(filePath);
    } catch (err) {
      alert('Failed to read file: ' + err.message);
    }
  };

  const saveFile = async () => {
    const config = selectedSession || connData;
    try {
      const res = await fetch(`${API_BASE}/api/sftp/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, path: viewingFile, content: fileContent })
      });
      const data = await res.json();
      if (!data.success) {
        alert(data.error);
      }
    } catch (err) {
      alert('Failed to save file: ' + err.message);
    }
  };

  const handleConnect = () => {
    setSelectedSession(null);
    connect(connData);
  };

  const handleSessionConnect = (session) => {
    setSelectedSession(session);
    connect(session);
  };

  const formatFileSize = (size) => {
    if (!size) return '-';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (size >= 1024 && i < units.length - 1) {
      size /= 1024;
      i++;
    }
    return `${size.toFixed(1)} ${units[i]}`;
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>Web SSH Terminal</h1>
        <nav className="nav">
          <button
            className={view === 'connect' ? 'active' : ''}
            onClick={() => setView('connect')}
          >
            Connect
          </button>
          {isConnected && (
            <button
              className={view === 'terminal' ? 'active' : ''}
              onClick={() => setView('terminal')}
            >
              Terminal
            </button>
          )}
          {isConnected && (
            <button
              className={view === 'sftp' ? 'active' : ''}
              onClick={() => {
                setView('sftp');
                loadSftpDir(currentPath);
              }}
            >
              Files
            </button>
          )}
        </nav>
        {isConnected && (
          <button className="disconnect-btn" onClick={disconnect}>
            Disconnect
          </button>
        )}
      </header>

      <main className="main-content">
        {view === 'connect' && (
          <div className="connect-view">
            <section className="saved-sessions">
              <h2>Saved Sessions</h2>
              {sessions.length === 0 ? (
                <p className="empty-state">No saved sessions yet</p>
              ) : (
                <div className="session-list">
                  {sessions.map((session) => (
                    <div key={session.id} className="session-card">
                      <div className="session-info">
                        <h3>{session.name}</h3>
                        <p>{session.username}@{session.host}:{session.port}</p>
                      </div>
                      <div className="session-actions">
                        <button onClick={() => handleSessionConnect(session)}>Connect</button>
                        <button onClick={() => editSession(session)}>Edit</button>
                        <button className="delete-btn" onClick={() => deleteSession(session.id)}>Delete</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="new-connection">
              <h2>New Connection</h2>
              <form onSubmit={(e) => { e.preventDefault(); handleConnect(); }}>
                <div className="form-group">
                  <label>Session Name (for saving)</label>
                  <input
                    type="text"
                    value={connData.name}
                    onChange={(e) => setConnData({ ...connData, name: e.target.value })}
                    placeholder="My Server"
                  />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Host *</label>
                    <input
                      type="text"
                      required
                      value={connData.host}
                      onChange={(e) => setConnData({ ...connData, host: e.target.value })}
                      placeholder="example.com"
                    />
                  </div>
                  <div className="form-group">
                    <label>Port</label>
                    <input
                      type="number"
                      value={connData.port}
                      onChange={(e) => setConnData({ ...connData, port: e.target.value })}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Username *</label>
                  <input
                    type="text"
                    required
                    value={connData.username}
                    onChange={(e) => setConnData({ ...connData, username: e.target.value })}
                    placeholder="root"
                  />
                </div>
                <div className="form-group">
                  <label>Password</label>
                  <input
                    type="password"
                    value={connData.password}
                    onChange={(e) => setConnData({ ...connData, password: e.target.value })}
                    placeholder="Leave empty if using key"
                  />
                </div>
                <div className="form-group">
                  <label>Private Key</label>
                  <textarea
                    value={connData.privateKey}
                    onChange={(e) => setConnData({ ...connData, privateKey: e.target.value })}
                    placeholder="Paste your private key here"
                    rows={4}
                  />
                </div>
                <div className="form-actions">
                  <button type="submit" className="primary-btn">Connect</button>
                  <button type="button" onClick={saveSession}>
                    {editingSessionId ? 'Update Session' : 'Save Session'}
                  </button>
                  {editingSessionId && (
                    <button type="button" onClick={cancelEdit}>Cancel</button>
                  )}
                </div>
              </form>
            </section>
          </div>
        )}

        {view === 'terminal' && (
          <div className="terminal-view">
            <div ref={terminalRef} className="terminal-container" />
          </div>
        )}

        {view === 'sftp' && (
          <div className="sftp-view">
            <div className="sftp-header">
              <h2>File Browser</h2>
              <div className="path-bar">
                <span>Path: {currentPath}</span>
                <button onClick={() => loadSftpDir('..')}>Up</button>
                <button onClick={() => loadSftpDir('/')}>Root</button>
              </div>
            </div>

            {viewingFile ? (
              <div className="file-editor">
                <div className="editor-header">
                  <span>Editing: {viewingFile}</span>
                  <button onClick={() => setViewingFile(null)}>Close</button>
                </div>
                <textarea
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  spellCheck={false}
                />
                <div className="editor-actions">
                  <button onClick={saveFile} className="primary-btn">Save</button>
                  <button onClick={() => setViewingFile(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="file-list">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Size</th>
                      <th>Permissions</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sftpFiles.map((file, i) => (
                      <tr key={i}>
                        <td>{file.name}</td>
                        <td>{file.type === 'd' ? 'Directory' : 'File'}</td>
                        <td>{formatFileSize(file.size)}</td>
                        <td>{file.rights}</td>
                        <td>
                          {file.type === 'd' ? (
                            <button onClick={() => loadSftpDir(`${currentPath}/${file.name}`.replace(/\/+/g, '/'))}>
                              Open
                            </button>
                          ) : (
                            <button onClick={() => viewFile(`${currentPath}/${file.name}`.replace(/\/+/g, '/'))}>
                              View
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
