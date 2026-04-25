import sql from 'mssql';
import dotenv from 'dotenv';
dotenv.config();

const DB_CONFIG = {
  server: process.env.DB_SERVER,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  options: { encrypt: false, trustServerCertificate: true }
};

const DEFAULT_TOKENS = [
  process.env.APIFY_TOKEN1,
  process.env.APIFY_TOKEN2
].filter(t => t);

// Rest of your setup code remains the same...

async function setup() {
  try {
    console.log('🔧 Connecting to database...');
    const pool = await sql.connect(DB_CONFIG);

    // 1. DROP table if exists (DELETE EVERYTHING)
    console.log('🗑️ Dropping existing table...');
    await pool.request().query(`
            IF EXISTS (SELECT * FROM sysobjects WHERE name='luma_token' AND xtype='U')
            DROP TABLE luma_token
        `);
    console.log('✅ Old table dropped');

    // 2. CREATE fresh table (without last_checked column)
    console.log('📋 Creating fresh table...');
    await pool.request().query(`
            CREATE TABLE luma_token (
                id INT IDENTITY(1,1) PRIMARY KEY,
                token NVARCHAR(200) NOT NULL UNIQUE,
                status BIT DEFAULT 1,
                usage_usd DECIMAL(10,4) DEFAULT 0,
                max_usd DECIMAL(10,4) DEFAULT 5,
                created_at DATETIME DEFAULT GETDATE()
            )
        `);
    console.log('✅ Fresh table created');

    // 3. INSERT default tokens
    console.log('🔑 Inserting default tokens...');
    for (const token of DEFAULT_TOKENS) {
      await pool.request()
        .input('token', sql.NVarChar, token)
        .query('INSERT INTO luma_token (token) VALUES (@token)');
      console.log(`   ✅ Inserted: ${token.substring(0, 45)}...`);
    }

    await pool.close();

    console.log('\n🎉 ========== SETUP COMPLETE ==========');
    console.log(`📊 Total tokens in DB: ${DEFAULT_TOKENS.length}`);
    console.log('🚀 Now run: npm start');
    console.log('='.repeat(45));

  } catch (err) {
    console.error('❌ Setup failed:', err.message);
  }
}

setup();