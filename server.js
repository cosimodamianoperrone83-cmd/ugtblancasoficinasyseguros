const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadCompanies } = require('./load_companies');

let companiesData = null;

try {
    companiesData = loadCompanies();
    console.log(`✓ Loaded ${companiesData.length} companies`);
} catch (error) {
    console.error('Error loading companies:', error);
    companiesData = [];
}

const DATABASE_FILE = './database.json';

// Carica i dati salvati dal database
function loadDatabase() {
    try {
        if (fs.existsSync(DATABASE_FILE)) {
            const data = fs.readFileSync(DATABASE_FILE, 'utf-8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.error('Error loading database:', error);
    }
    return { companies: {} };
}

// Salva i dati nel database
function saveDatabase(data) {
    try {
        fs.writeFileSync(DATABASE_FILE, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error('Error saving database:', error);
        return false;
    }
}

const server = http.createServer((req, res) => {
    let filePath = '.' + req.url;
    
    if (filePath === './') {
        filePath = './app.html';
    }

    if (req.url === '/api/companies') {
        res.writeHead(200, { 
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache'
        });
        res.end(JSON.stringify(companiesData));
        return;
    }

    // Endpoint per caricare i dati salvati
    if (req.url === '/api/load-data' && req.method === 'GET') {
        const db = loadDatabase();
        res.writeHead(200, { 
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache'
        });
        res.end(JSON.stringify(db));
        return;
    }

    // Endpoint per salvare i dati
    if (req.url === '/api/save-data' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
        });
        req.on('end', () => {
            try {
                const newData = JSON.parse(body);
                const db = loadDatabase();
                
                // Merge i nuovi dati con quelli esistenti invece di sovrascrivere
                if (newData.companies) {
                    if (!db.companies) db.companies = {};
                    Object.keys(newData.companies).forEach(companyId => {
                        const existingCompanyData = db.companies[companyId] || {};
                        const newCompanyData = newData.companies[companyId];
                        
                        // Aggiungi timestamp alla modifica
                        newCompanyData.lastModified = Date.now();
                        
                        db.companies[companyId] = { ...existingCompanyData, ...newCompanyData };
                    });
                }
                
                const success = saveDatabase(db);
                res.writeHead(success ? 200 : 500, { 
                    'Content-Type': 'application/json' 
                });
                res.end(JSON.stringify({ 
                    success, 
                    message: success ? 'Dati salvati con successo' : 'Errore nel salvataggio' 
                }));
            } catch (error) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: error.message }));
            }
        });
        return;
    }

    // Endpoint per aggiornare completamente un'azienda
    if (req.url === '/api/update-company' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
        });
        req.on('end', () => {
            try {
                const updatedCompany = JSON.parse(body);
                const companyIndex = companiesData.findIndex(c => c.id === updatedCompany.id);
                
                if (companyIndex !== -1) {
                    companiesData[companyIndex] = { ...companiesData[companyIndex], ...updatedCompany };
                    
                    const db = loadDatabase();
                    if (!db.companies) db.companies = {};
                    
                    // Merge con i dati esistenti nel database invece di sovrascrivere
                    const existingDbData = db.companies[updatedCompany.id] || {};
                    
                    // Aggiungi timestamp alla modifica
                    updatedCompany.lastModified = Date.now();
                    
                    db.companies[updatedCompany.id] = { ...existingDbData, ...updatedCompany };
                    
                    const success = saveDatabase(db);
                    res.writeHead(success ? 200 : 500, { 
                        'Content-Type': 'application/json' 
                    });
                    res.end(JSON.stringify({ 
                        success, 
                        company: companiesData[companyIndex],
                        message: success ? 'Azienda aggiornata con successo' : 'Errore nell\'aggiornamento' 
                    }));
                } else {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Azienda non trovata' }));
                }
            } catch (error) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: error.message }));
            }
        });
        return;
    }

    const extname = path.extname(filePath);
    const contentTypes = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.csv': 'text/csv',
        '.png': 'image/png',
        '.jpg': 'image/jpg',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon'
    };
    
    const contentType = contentTypes[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 - Archivo no encontrado</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end('Error del servidor: ' + error.code, 'utf-8');
            }
        } else {
            res.writeHead(200, { 
                'Content-Type': contentType,
                'Cache-Control': 'no-cache, no-store, must-revalidate'
            });
            res.end(content, 'utf-8');
        }
    });
});

const PORT = 5000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`✓ Servidor activo en puerto ${PORT}`);
    console.log(`✓ Aplicación disponible en: http://0.0.0.0:${PORT}`);
});
