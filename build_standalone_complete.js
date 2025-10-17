const fs = require('fs');
const { loadCompanies } = require('./load_companies');

const companies = loadCompanies();
const appJs = fs.readFileSync('app.js', 'utf-8');
const appHtml = fs.readFileSync('app.html', 'utf-8');

const modifiedJs = appJs.replace(
    'async function loadCompaniesFromAPI() {\n    try {\n        const response = await fetch(\'/api/companies\');\n        const companies = await response.json();\n        \n        allCompanies = companies;',
    `async function loadCompaniesFromAPI() {
    try {
        const companies = EMBEDDED_COMPANIES_DATA;
        
        allCompanies = companies;`
);

const finalJs = `
const EMBEDDED_COMPANIES_DATA = ${JSON.stringify(companies)};

${modifiedJs}
`;

const standaloneHtml = appHtml.replace(
    '<script src="app.js"></script>',
    `<script>${finalJs}</script>`
);

fs.writeFileSync('mapa_valencia_standalone.html', standaloneHtml);
console.log('✓ File standalone creato: mapa_valencia_standalone.html');
console.log(`✓ Contiene ${companies.length} aziende`);
