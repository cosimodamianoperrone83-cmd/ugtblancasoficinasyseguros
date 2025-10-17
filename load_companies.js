const fs = require('fs');
const Papa = require('papaparse');

function loadCompanies() {
    const csvFiles = [
        'attached_assets/Primi 500 con localizz_1760560429644.csv',
        'attached_assets/Secondi 500 con localizz_1760560429644.csv',
        'attached_assets/Ultimi 235 con localizz_1760560429644.csv'
    ];

    const allCompanies = [];

    csvFiles.forEach(file => {
        console.log(`Loading ${file}...`);
        let csvData = fs.readFileSync(file, 'utf-8');
        
        if (csvData.charCodeAt(0) === 0xFEFF) {
            csvData = csvData.slice(1);
        }
        
        const result = Papa.parse(csvData, {
            header: true,
            skipEmptyLines: true
        });

        console.log(`Parsed ${result.data.length} rows from ${file}`);
        if (result.data.length > 0) {
            console.log('First row:', result.data[0]);
            console.log('Keys:', Object.keys(result.data[0]));
        }

        result.data.forEach((row, rowIndex) => {
            const fullRow = row.original_Entidad || '';
            
            const cleanValue = (str) => {
                if (!str) return '';
                return str.replace(/^"|"$/g, '').replace(/""/g, '"').trim();
            };
            
            // Estrai le coordinate dalla stringa usando regex (più flessibile)
            const coordPattern = /([-]?\d+\.\d{4,})/g;
            const coords = fullRow.match(coordPattern);
            
            let lat, lon;
            
            if (!coords || coords.length < 2) {
                // Prova un pattern alternativo per coordinate
                const altPattern = /([-]?\d+\.\d+)/g;
                const altCoords = fullRow.match(altPattern);
                if (!altCoords || altCoords.length < 2) {
                    console.log(`Skipped row ${rowIndex}: no valid coordinates found in: ${fullRow.substring(0, 100)}...`);
                    return;
                }
                lat = parseFloat(altCoords[altCoords.length - 2]);
                lon = parseFloat(altCoords[altCoords.length - 1]);
            } else {
                lat = parseFloat(coords[coords.length - 2]);
                lon = parseFloat(coords[coords.length - 1]);
            }
            
            if (!lat || !lon || isNaN(lat) || isNaN(lon)) {
                console.log(`Skipped row ${rowIndex}: invalid lat/lon values - lat: ${lat}, lon: ${lon}`);
                return;
            }
            
            const postalCodeMatch = fullRow.match(/,\s*(\d{5})\s*,/);
            const postalCode = postalCodeMatch ? postalCodeMatch[1] : '';
            
            const addressMatch = fullRow.match(/(calle|avenida|plaza|paseo|carrer|avinguda|plaça|CM|c\/|av\.)\s+([^,]+)/i);
            const address = addressMatch ? cleanValue(addressMatch[0]) : '';
            
            // Estrai il nome della strada (senza numeri civici)
            let streetName = '';
            if (addressMatch) {
                // Prendi la parte dopo il tipo di strada e rimuovi i numeri alla fine
                const fullStreet = cleanValue(addressMatch[0]);
                const streetParts = fullStreet.match(/(calle|avenida|plaza|paseo|carrer|avinguda|plaça|CM|c\/|av\.)\s+([A-Za-zÀ-ÿ\s]+)/i);
                if (streetParts && streetParts[2]) {
                    streetName = streetParts[0].trim();
                } else {
                    // Fallback: usa l'indirizzo completo senza numeri finali
                    streetName = fullStreet.replace(/\s+\d+.*$/, '').trim();
                }
            }
            
            const parts = fullRow.split(',');
            let city = 'Valencia';
            if (postalCode) {
                const postalIndex = parts.findIndex(p => p.includes(postalCode));
                if (postalIndex > 0) {
                    city = cleanValue(parts[postalIndex - 1]) || 'Valencia';
                }
            }
            
            let companyName = '';
            if (addressMatch) {
                const addressPos = fullRow.indexOf(addressMatch[0]);
                companyName = cleanValue(fullRow.substring(0, addressPos));
                companyName = companyName.replace(/,\s*$/, '');
            } else {
                companyName = cleanValue(parts[0]);
            }

            const company = {
                id: `company_${allCompanies.length}`,
                name: companyName,
                address: address,
                city: city,
                postalCode: postalCode,
                street: streetName,
                lat: lat,
                lon: lon,
                formatted: address + ', ' + city,
                status: 'pending',
                comments: ''
            };
            allCompanies.push(company);
        });
    });

    console.log(`Total companies loaded: ${allCompanies.length}`);
    return allCompanies;
}

module.exports = { loadCompanies };
