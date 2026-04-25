import express from 'express';
import sql from 'mssql';
import axios from 'axios';
import dotenv from 'dotenv';
dotenv.config();

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const DB_CONFIG = {
  server: process.env.DB_SERVER,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  options: { encrypt: false, trustServerCertificate: true }
};

// Rest of your server code remains the same...
// ============= HELPER FUNCTIONS =============

async function checkTokenLimit(token) {
  try {
    const url = `https://api.apify.com/v2/users/me/limits?token=${token}`;
    const response = await axios.get(url, { timeout: 10000 });
    const usedUsd = response.data.data.current.monthlyUsageUsd;
    const maxUsd = response.data.data.limits.maxMonthlyUsageUsd;
    return { usedUsd, maxUsd, remainingUsd: maxUsd - usedUsd };
  } catch (error) {
    return { error: error.message };
  }
}

async function getAllTokens() {
  const pool = await sql.connect(DB_CONFIG);
  const result = await pool.request().query('SELECT * FROM luma_token ORDER BY id DESC');
  await pool.close();
  return result.recordset;
}

async function addTokenToDB(token) {
  const pool = await sql.connect(DB_CONFIG);
  await pool.request()
    .input('token', sql.NVarChar, token)
    .query('INSERT INTO luma_token (token) VALUES (@token)');
  await pool.close();
}

async function updateTokenStatus(id, status, usageUsd) {
  const pool = await sql.connect(DB_CONFIG);
  await pool.request()
    .input('id', sql.Int, id)
    .input('status', sql.Bit, status)
    .input('usage_usd', sql.Decimal(10, 4), usageUsd || 0)
    .query(`UPDATE luma_token SET status = @status, usage_usd = @usage_usd WHERE id = @id`);
  await pool.close();
}

async function deleteAllTokens() {
  const pool = await sql.connect(DB_CONFIG);
  await pool.request().query('DELETE FROM luma_token');
  await pool.close();
}

// ============= MAIN PAGE WITH HTML =============

app.get('/', async (req, res) => {
  let tokens = [];
  try {
    tokens = await getAllTokens();
  } catch (err) { console.log(err); }

  res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Luma Token Manager</title>
            <style>
                body { font-family: Arial; max-width: 1000px; margin: 50px auto; padding: 20px; background: #f0f2f5; }
                .container { background: white; padding: 25px; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
                h1 { color: #333; margin-top: 0; }
                h2 { color: #555; font-size: 18px; margin-top: 20px; }
                input, button { padding: 10px; margin: 5px; border-radius: 5px; }
                input { width: 60%; border: 1px solid #ddd; }
                button { background: #007bff; color: white; border: none; cursor: pointer; }
                button:hover { background: #0056b3; }
                .btn-danger { background: #dc3545; }
                .btn-danger:hover { background: #c82333; }
                .btn-success { background: #28a745; }
                .btn-success:hover { background: #218838; }
                .btn-warning { background: #ffc107; color: #333; }
                .btn-warning:hover { background: #e0a800; }
                table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                th, td { border: 1px solid #ddd; padding: 10px; text-align: left; }
                th { background: #007bff; color: white; }
                .active { color: green; font-weight: bold; }
                .finished { color: red; font-weight: bold; }
                .message { padding: 10px; margin: 10px 0; border-radius: 5px; }
                .success { background: #d4edda; color: #155724; border: 1px solid #c3e6cb; }
                .error { background: #f8d7da; color: #721c24; border: 1px solid #f5c6cb; }
                .info { background: #d1ecf1; color: #0c5460; border: 1px solid #bee5eb; }
                code { background: #f4f4f4; padding: 2px 5px; border-radius: 3px; font-size: 12px; }
                .button-group { display: flex; gap: 10px; margin: 20px 0; flex-wrap: wrap; }
            </style>
        </head>
        <body>
            <div class="container">
                <h1>🔑 Luma Token Manager</h1>
                
                <div id="message"></div>
                
                <div class="button-group">
                    <button id="deleteAllBtn" class="btn-danger">🗑️ DELETE ALL TOKENS</button>
                    <button id="refreshBtn" class="btn-success">🔄 Refresh List</button>
                    <button id="checkAllBtn" class="btn-warning">🔍 Check All Tokens</button>
                </div>
                
                <h2>➕ Add New Token</h2>
                <form id="addTokenForm">
                    <input type="text" id="tokenInput" placeholder="apify_api_xxxxxxxxxxxxx" size="50" required>
                    <button type="submit">💾 Add Token</button>
                </form>
                
                <hr>
                
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h2>📋 Token List</h2>
                    <span id="tokenCount"></span>
                </div>
                <div id="tokenList">
                    ${renderTable(tokens)}
                </div>
            </div>
            
            <script>
                // Add Token
                document.getElementById('addTokenForm').onsubmit = async (e) => {
                    e.preventDefault();
                    const token = document.getElementById('tokenInput').value;
                    showMessage('⏳ Adding token...', 'info');
                    
                    const response = await fetch('/add-token', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ token })
                    });
                    
                    const result = await response.json();
                    if (response.ok) {
                        showMessage('✅ Token added successfully!', 'success');
                        document.getElementById('tokenInput').value = '';
                        loadTokens();
                    } else {
                        showMessage('❌ ' + result.error, 'error');
                    }
                };
                
                // Refresh List (Read Me)
                document.getElementById('refreshBtn').onclick = () => loadTokens();
                
                // Delete ALL Tokens
                document.getElementById('deleteAllBtn').onclick = async () => {
                    if(confirm('⚠️⚠️⚠️ WARNING: This will DELETE ALL tokens from database! Are you sure?')) {
                        if(confirm('⚠️ FINAL WARNING: This action cannot be undone! Delete all tokens?')) {
                            showMessage('⏳ Deleting all tokens...', 'info');
                            const response = await fetch('/delete-all-tokens', { method: 'DELETE' });
                            if (response.ok) {
                                showMessage('🗑️ All tokens deleted successfully!', 'success');
                                loadTokens();
                            }
                        }
                    }
                };
                
                // Check All Tokens
                document.getElementById('checkAllBtn').onclick = async () => {
                    showMessage('⏳ Checking all tokens limits... This may take a moment.', 'info');
                    const response = await fetch('/check-all-tokens', { method: 'POST' });
                    const result = await response.json();
                    showMessage(result.message, 'success');
                    loadTokens();
                };
                
                async function loadTokens() {
                    const response = await fetch('/get-tokens');
                    const html = await response.text();
                    document.getElementById('tokenList').innerHTML = html;
                    
                    const countResponse = await fetch('/token-count');
                    const count = await countResponse.json();
                    document.getElementById('tokenCount').innerHTML = \`📊 Total: \${count.count} tokens\`;
                }
                
                async function checkToken(id, token) {
                    showMessage('⏳ Checking token limit via Apify API...', 'info');
                    
                    const response = await fetch('/check-token', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ id, token })
                    });
                    
                    const result = await response.json();
                    showMessage('✅ ' + result.message, 'success');
                    setTimeout(() => loadTokens(), 2000);
                }
                
                async function deleteToken(id) {
                    if(confirm('⚠️ Delete this token?')) {
                        const response = await fetch('/delete-token', {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ id })
                        });
                        loadTokens();
                    }
                }
                
                function showMessage(msg, type) {
                    const msgDiv = document.getElementById('message');
                    msgDiv.innerHTML = \`<div class="message \${type}">\${msg}</div>\`;
                    setTimeout(() => {
                        if(msgDiv.innerHTML === msgDiv.innerHTML) msgDiv.innerHTML = '';
                    }, 4000);
                }
            </script>
        </body>
        </html>
    `);
});

function renderTable(tokens) {
  if (!tokens || tokens.length === 0) {
    return '<p style="text-align: center; padding: 40px;">📭 No tokens found. Add your first token above!</p>';
  }

  return `
        <table>
            <thead>
                <tr><th>ID</th><th>Token</th><th>Status</th><th>Usage ($)</th><th>Actions</th></tr>
            </thead>
            <tbody>
                ${tokens.map(t => `
                    <tr>
                        <td>${t.id}</td>
                        <td><code>${t.token.substring(0, 45)}...</code></td>
                        <td class="${t.status === 1 ? 'active' : 'finished'}">${t.status === 1 ? '✅ Active' : '❌ Finished'}</td>
                        <td>$${(t.usage_usd || 0).toFixed(4)} / $5</td>
                        <td>
                            <button onclick="checkToken(${t.id}, '${t.token}')" style="background:#28a745;">🔍 Check</button>
                            <button onclick="deleteToken(${t.id})" class="btn-danger">🗑️ Delete</button>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
}

// ============= API ENDPOINTS =============

app.post('/add-token', async (req, res) => {
  const { token } = req.body;
  if (!token || !token.startsWith('apify_api_')) {
    return res.status(400).json({ error: 'Invalid token format. Must start with apify_api_' });
  }
  try {
    await addTokenToDB(token);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/get-tokens', async (req, res) => {
  try {
    const tokens = await getAllTokens();
    res.send(renderTable(tokens));
  } catch (err) {
    res.send('<p>Error loading tokens</p>');
  }
});

app.get('/token-count', async (req, res) => {
  try {
    const pool = await sql.connect(DB_CONFIG);
    const result = await pool.request().query('SELECT COUNT(*) as count FROM luma_token');
    await pool.close();
    res.json({ count: result.recordset[0].count });
  } catch (err) {
    res.json({ count: 0 });
  }
});

app.post('/check-token', async (req, res) => {
  const { id, token } = req.body;
  const usage = await checkTokenLimit(token);

  if (usage.error) {
    return res.json({ message: `Error: ${usage.error}` });
  }

  const isFinished = usage.remainingUsd <= 0 || usage.usedUsd >= 4.9;
  await updateTokenStatus(id, isFinished ? 0 : 1, usage.usedUsd);

  res.json({
    message: `💰 Used: $${usage.usedUsd.toFixed(4)} / $5 | Remaining: $${usage.remainingUsd.toFixed(4)} | Status: ${isFinished ? '❌ FINISHED' : '✅ Active'}`
  });
});

app.post('/check-all-tokens', async (req, res) => {
  const tokens = await getAllTokens();
  let active = 0, finished = 0;

  for (const token of tokens) {
    const usage = await checkTokenLimit(token.token);
    if (!usage.error) {
      const isFinished = usage.remainingUsd <= 0 || usage.usedUsd >= 4.9;
      await updateTokenStatus(token.id, isFinished ? 0 : 1, usage.usedUsd);
      if (isFinished) finished++;
      else active++;
    }
  }

  res.json({ message: `✅ Checked ${tokens.length} tokens | Active: ${active} | Finished: ${finished}` });
});

app.delete('/delete-token', async (req, res) => {
  const { id } = req.body;
  const pool = await sql.connect(DB_CONFIG);
  await pool.request().input('id', sql.Int, id).query('DELETE FROM luma_token WHERE id = @id');
  await pool.close();
  res.json({ success: true });
});

app.delete('/delete-all-tokens', async (req, res) => {
  await deleteAllTokens();
  res.json({ success: true });
});

// ============= START SERVER =============
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚀 Server running on http://localhost:${PORT}`);
  console.log(`📋 Open your browser and go to: http://localhost:${PORT}`);
  console.log('\n⚠️  NOTE: Run "npm run setup" first to create table and add default tokens!');
});