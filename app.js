let map;
let allCompanies = [];
let markers = [];
let selectedCompanies = new Set();
let selectedStreets = [];
let allStreets = [];
let isLassoMode = false;
let lassoLayer = null;
let lassoPoints = [];
let lassoStartMarker = null;
let lassoPointMarkers = [];
let lastTapTime = 0;
let isFiltered = false;
let lassoHelpMessage = null;
let isNearStartPoint = false;
let drawnItems = new L.FeatureGroup();
let currentEditingCompany = null;
let isEditMode = false;

const valenciaCenter = [39.4699, -0.3763];

function initMap() {
    map = L.map('map').setView(valenciaCenter, 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);

    map.addLayer(drawnItems);

    loadStoredData();
    loadCompaniesFromAPI();
    
    // Fix per mobile: ricalcola le dimensioni della mappa
    setTimeout(() => {
        map.invalidateSize();
    }, 100);
    
    // Ricalcola anche quando la finestra viene ridimensionata
    window.addEventListener('resize', () => {
        map.invalidateSize();
    });
}

async function loadCompaniesFromAPI() {
    try {
        const response = await fetch('/api/companies');
        const companies = await response.json();
        
        allCompanies = companies;
        await mergeStoredData();  // Aspetta il caricamento dei dati
        buildStreetSearch();
        setupStreetAutocomplete();
        addMarkersToMap();
        updateCompaniesList();
        updateStats();
        
        // Fix per mobile: ricalcola le dimensioni dopo il caricamento dei marker
        setTimeout(() => {
            if (map) map.invalidateSize();
        }, 200);
        
        console.log(`✓ Loaded ${allCompanies.length} companies`);
    } catch (error) {
        console.error('Error loading companies:', error);
        alert('Error al cargar las empresas. Por favor, recarga la página.');
    }
}

async function mergeStoredData() {
    try {
        // Carica prima dal database server
        const response = await fetch('/api/load-data');
        const db = await response.json();
        
        if (db.companies) {
            Object.keys(db.companies).forEach(companyId => {
                const company = allCompanies.find(c => c.id === companyId);
                if (company) {
                    const savedData = db.companies[companyId];
                    company.status = savedData.status || 'pending';
                    company.comments = savedData.comments || '';
                    
                    // Aggiorna tutti i campi modificabili
                    if (savedData.name !== undefined) company.name = savedData.name;
                    if (savedData.address !== undefined) company.address = savedData.address;
                    if (savedData.city !== undefined) company.city = savedData.city;
                    if (savedData.postalCode !== undefined) company.postalCode = savedData.postalCode;
                    if (savedData.street !== undefined) company.street = savedData.street;
                    if (savedData.lat !== undefined) company.lat = savedData.lat;
                    if (savedData.lon !== undefined) company.lon = savedData.lon;
                    if (savedData.lastModified !== undefined) company.lastModified = savedData.lastModified;
                }
            });
            console.log('✓ Dati caricati dal database');
        }
    } catch (error) {
        console.error('Errore caricamento database:', error);
        // Fallback a localStorage
        const stored = localStorage.getItem('companiesData');
        if (stored) {
            try {
                const storedData = JSON.parse(stored);
                Object.keys(storedData).forEach(companyId => {
                    const company = allCompanies.find(c => c.id === companyId);
                    if (company) {
                        company.status = storedData[companyId].status || 'pending';
                        company.comments = storedData[companyId].comments || '';
                    }
                });
            } catch (e) {
                console.error('Error loading stored data:', e);
            }
        }
    }
}

async function saveData() {
    const companiesData = {};
    allCompanies.forEach(c => {
        if (c.status !== 'pending' || c.comments) {
            companiesData[c.id] = {
                status: c.status,
                comments: c.comments
            };
        }
    });
    
    try {
        const response = await fetch('/api/save-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ companies: companiesData })
        });
        const result = await response.json();
        if (result.success) {
            console.log('✓ Dati salvati nel database');
        }
    } catch (error) {
        console.error('Errore salvataggio database:', error);
        // Fallback a localStorage se il server non risponde
        localStorage.setItem('companiesData', JSON.stringify(companiesData));
    }
}

function loadStoredData() {
    const stored = localStorage.getItem('selectedCompanies');
    if (stored) {
        selectedCompanies = new Set(JSON.parse(stored));
    }
}

function saveSelectedCompanies() {
    localStorage.setItem('selectedCompanies', JSON.stringify([...selectedCompanies]));
}

function getMarkerColor(status) {
    switch(status) {
        case 'abierto': return 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)';  // Verde più brillante
        case 'nointeresado': return 'linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)';  // Rosa/Rosso brillante
        case 'seguimiento': return 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)';  // Arancione brillante
        default: return 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)';  // Blu brillante invece di grigio
    }
}

function getMarkerShadow(status) {
    switch(status) {
        case 'abierto': return '0 4px 12px rgba(34, 197, 94, 0.6)';
        case 'nointeresado': return '0 4px 12px rgba(244, 63, 94, 0.6)';
        case 'seguimiento': return '0 4px 12px rgba(245, 158, 11, 0.6)';
        default: return '0 4px 12px rgba(59, 130, 246, 0.6)';
    }
}

function createCustomIcon(gradient, shadow) {
    return L.divIcon({
        className: 'custom-marker',
        html: `<div style="background: ${gradient}; width: 18px; height: 18px; border-radius: 50%; border: 3px solid white; box-shadow: ${shadow};"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9]
    });
}

function addMarkersToMap() {
    markers.forEach(m => map.removeLayer(m.marker));
    markers = [];

    const locationGroups = {};
    
    allCompanies.forEach(company => {
        if (isFiltered && !selectedCompanies.has(company.id)) {
            return;
        }
        
        // Filtro per strade selezionate
        if (selectedStreets.length > 0) {
            const matchesStreet = selectedStreets.some(street => 
                company.street && company.street.toLowerCase().includes(street.toLowerCase()) ||
                company.address && company.address.toLowerCase().includes(street.toLowerCase())
            );
            if (!matchesStreet) {
                return;
            }
        }

        const locationKey = `${company.lat.toFixed(6)}_${company.lon.toFixed(6)}`;
        
        if (!locationGroups[locationKey]) {
            locationGroups[locationKey] = [];
        }
        locationGroups[locationKey].push(company);
    });

    Object.values(locationGroups).forEach(companiesAtLocation => {
        const firstCompany = companiesAtLocation[0];
        const isMultiple = companiesAtLocation.length > 1;
        
        // Conta quante sono selezionate in questo gruppo
        const selectedInGroup = companiesAtLocation.filter(c => selectedCompanies.has(c.id)).length;
        const allSelected = selectedInGroup === companiesAtLocation.length && selectedInGroup > 0;
        
        // Colore del marker: verde se tutte selezionate, viola se raggruppamento misto, altrimenti status
        let gradient, shadow;
        if (isMultiple) {
            if (allSelected) {
                gradient = 'linear-gradient(135deg, #10b981 0%, #059669 100%)'; // Verde se tutte selezionate
                shadow = '0 2px 12px rgba(16, 185, 129, 0.5)';
            } else {
                gradient = 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)'; // Viola per raggruppamento
                shadow = '0 2px 12px rgba(139, 92, 246, 0.5)';
            }
        } else {
            gradient = getMarkerColor(firstCompany.status);
            shadow = getMarkerShadow(firstCompany.status);
        }
        
        const iconHtml = isMultiple ? 
            `<div style="background: ${gradient}; width: 32px; height: 32px; border-radius: 50%; border: 4px solid white; box-shadow: ${shadow}; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 13px;">${companiesAtLocation.length}</div>` :
            `<div style="background: ${gradient}; width: 26px; height: 26px; border-radius: 50%; border: 4px solid white; box-shadow: ${shadow};"></div>`;
        
        const customIcon = L.divIcon({
            className: 'custom-marker',
            html: iconHtml,
            iconSize: isMultiple ? [32, 32] : [26, 26],
            iconAnchor: isMultiple ? [16, 16] : [13, 13]
        });
        
        const marker = L.marker([firstCompany.lat, firstCompany.lon], {
            icon: customIcon,
            draggable: !isMultiple && isEditMode
        });

        if (!isMultiple && isEditMode) {
            marker.on('dragend', function(e) {
                const newLatLng = e.target.getLatLng();
                updateCompanyCoordinates(firstCompany.id, newLatLng.lat, newLatLng.lng);
            });
        }

        let popupContent = '';
        
        if (isMultiple) {
            const selectionInfo = selectedInGroup > 0 ? 
                `<span style="color: #10b981; font-weight: 600;"> (${selectedInGroup} selezionate)</span>` : '';
            
            popupContent = `
                <div style="min-width: 280px; max-width: 350px; font-family: 'Inter', sans-serif;">
                    <div style="font-weight: 700; font-size: 16px; color: #1a1d23; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 2px solid #e5e7eb;">
                        ${companiesAtLocation.length} aziende in questa posizione${selectionInfo}
                    </div>
                    <div style="font-size: 12px; color: #6b7280; margin-bottom: 12px;">
                        ${firstCompany.address}, ${firstCompany.city}
                    </div>
                    <div style="max-height: 300px; overflow-y: auto;">
                        ${companiesAtLocation.map(company => {
                            const statusLabel = {
                                'abierto': 'Abierto al comité',
                                'nointeresado': 'No interesado',
                                'seguimiento': 'Seguimiento',
                                'pending': 'Pendiente'
                            }[company.status] || 'Pendiente';

                            const statusColor = {
                                'abierto': '#10b981',
                                'nointeresado': '#ef4444',
                                'seguimiento': '#f59e0b',
                                'pending': '#6b7280'
                            }[company.status] || '#6b7280';

                            const isSelected = selectedCompanies.has(company.id);
                            const selectionBadge = isSelected ? 
                                '<span style="display: inline-block; padding: 4px 8px; background: #10b981; color: white; border-radius: 4px; font-size: 11px; font-weight: 600; margin-left: 6px;">✓ Selezionata</span>' : 
                                '<span style="display: inline-block; padding: 4px 8px; background: #e5e7eb; color: #6b7280; border-radius: 4px; font-size: 11px; font-weight: 600; margin-left: 6px;">Click per selezionare</span>';
                            
                            return `
                                <div style="padding: 10px; margin-bottom: 8px; background: ${isSelected ? '#ecfdf5' : '#f9fafb'}; border-radius: 8px; border-left: 3px solid ${statusColor}; cursor: pointer; border: ${isSelected ? '2px solid #10b981' : '1px solid #e5e7eb'};" 
                                     onclick="selectCompanyFromPopup('${company.id}')">
                                    <div style="font-weight: 600; font-size: 14px; color: #1a1d23; margin-bottom: 4px;">${company.name}</div>
                                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                        <div style="display: inline-block; padding: 4px 8px; background: ${statusColor}; color: white; border-radius: 4px; font-size: 11px; font-weight: 600;">
                                            ${statusLabel}
                                        </div>
                                        ${selectionBadge}
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        } else {
            const company = firstCompany;
            const statusLabel = {
                'abierto': 'Abierto al comité',
                'nointeresado': 'No interesado',
                'seguimiento': 'Seguimiento',
                'pending': 'Pendiente'
            }[company.status] || 'Pendiente';

            const statusColor = {
                'abierto': '#10b981',
                'nointeresado': '#ef4444',
                'seguimiento': '#f59e0b',
                'pending': '#6b7280'
            }[company.status] || '#6b7280';

            const isSelected = selectedCompanies.has(company.id);
            const selectionBadge = isSelected ? 
                '<span style="display: inline-block; padding: 4px 8px; background: #10b981; color: white; border-radius: 4px; font-size: 11px; font-weight: 600; margin-left: 6px;">✓ Selezionata</span>' : 
                '<span style="display: inline-block; padding: 4px 8px; background: #e5e7eb; color: #6b7280; border-radius: 4px; font-size: 11px; font-weight: 600; margin-left: 6px;">Click per selezionare</span>';

            popupContent = `
                <div style="min-width: 280px; font-family: 'Inter', sans-serif;">
                    <div style="cursor: pointer; padding: 10px; background: ${isSelected ? '#ecfdf5' : '#f9fafb'}; border-radius: 8px; border: ${isSelected ? '2px solid #10b981' : '1px solid #e5e7eb'}; margin-bottom: 10px;" 
                         onclick="selectCompanyFromPopup('${company.id}')">
                        <div style="font-weight: 700; font-size: 15px; color: #1a1d23; margin-bottom: 8px;">${company.name}</div>
                        <div style="font-size: 13px; color: #6b7280; margin-bottom: 10px; line-height: 1.4;">
                            ${company.address}<br>${company.city} - ${company.postalCode}
                        </div>
                        ${selectionBadge}
                    </div>
                    <div style="margin-bottom: 10px;">
                        <div style="font-size: 12px; font-weight: 600; color: #6b7280; margin-bottom: 6px;">Estado:</div>
                        <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                            <button onclick="event.stopPropagation(); updateCompanyStatus('${company.id}', 'abierto')" 
                                style="flex: 1; min-width: 120px; padding: 8px 12px; background: ${company.status === 'abierto' ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)' : '#d4f4dd'}; 
                                color: ${company.status === 'abierto' ? 'white' : '#0d663e'}; border: none; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; font-family: 'Inter', sans-serif;">
                                ✓ Abierto
                            </button>
                            <button onclick="event.stopPropagation(); updateCompanyStatus('${company.id}', 'nointeresado')" 
                                style="flex: 1; min-width: 120px; padding: 8px 12px; background: ${company.status === 'nointeresado' ? 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)' : '#fee2e2'}; 
                                color: ${company.status === 'nointeresado' ? 'white' : '#991b1b'}; border: none; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; font-family: 'Inter', sans-serif;">
                                ✗ No interesado
                            </button>
                            <button onclick="event.stopPropagation(); updateCompanyStatus('${company.id}', 'seguimiento')" 
                                style="flex: 1; min-width: 120px; padding: 8px 12px; background: ${company.status === 'seguimiento' ? 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)' : '#fef3c7'}; 
                                color: ${company.status === 'seguimiento' ? 'white' : '#92400e'}; border: none; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; font-family: 'Inter', sans-serif;">
                                ⏳ Seguimiento
                            </button>
                        </div>
                    </div>
                    ${company.comments ? `<div style="font-size: 12px; color: #6b7280; padding: 8px; background: #f9fafb; border-radius: 6px; margin-bottom: 10px;"><strong>Nota:</strong> ${company.comments}</div>` : ''}
                    <button onclick="openEditModal('${company.id}')" style="width: 100%; padding: 10px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: 'Inter', sans-serif;">
                        ✏️ Modifica Completa
                    </button>
                </div>
            `;
        }
        
        marker.bindPopup(popupContent, { maxWidth: 400 });

        marker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            marker.openPopup();
        });

        marker.addTo(map);
        markers.push({ marker: marker, companies: companiesAtLocation });
    });
}

function selectCompanyFromPopup(companyId) {
    const company = allCompanies.find(c => c.id === companyId);
    if (company) {
        toggleCompanySelection(companyId);
        addMarkersToMap(); // Aggiorna i marker per mostrare lo stato di selezione
        
        const listItem = document.querySelector(`[onclick*="${companyId}"]`);
        if (listItem) {
            listItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }
}

function updateCompaniesList() {
    const container = document.getElementById('companies-list');
    const searchTerm = document.getElementById('company-search').value.toLowerCase();
    
    let displayCompanies = allCompanies;
    
    // Filtro per selezione (quando è attivo il filtro "solo selezionate")
    if (isFiltered && selectedCompanies.size > 0) {
        displayCompanies = displayCompanies.filter(c => selectedCompanies.has(c.id));
    }
    
    // Filtro per strade selezionate
    if (selectedStreets.length > 0) {
        displayCompanies = displayCompanies.filter(c => 
            selectedStreets.some(street => 
                c.street && c.street.toLowerCase().includes(street.toLowerCase()) ||
                c.address && c.address.toLowerCase().includes(street.toLowerCase())
            )
        );
    }
    
    if (searchTerm) {
        displayCompanies = displayCompanies.filter(c =>
            c.name.toLowerCase().includes(searchTerm) ||
            c.address.toLowerCase().includes(searchTerm)
        );
    }

    container.innerHTML = '';
    
    displayCompanies.forEach(company => {
        const isSelected = selectedCompanies.has(company.id);
        const div = document.createElement('div');
        div.className = `company-item ${isSelected ? 'selected' : ''}`;
        
        div.innerHTML = `
            <div class="company-name">${company.name}</div>
            <div class="company-address">${company.address}, ${company.city}</div>
            <div class="company-status">
                <button class="status-btn abierto ${company.status === 'abierto' ? 'active' : ''}" 
                    onclick="updateCompanyStatus('${company.id}', 'abierto')">
                    Abierto al comité
                </button>
                <button class="status-btn nointeresado ${company.status === 'nointeresado' ? 'active' : ''}"
                    onclick="updateCompanyStatus('${company.id}', 'nointeresado')">
                    No interesado
                </button>
                <button class="status-btn seguimiento ${company.status === 'seguimiento' ? 'active' : ''}"
                    onclick="updateCompanyStatus('${company.id}', 'seguimiento')">
                    Seguimiento
                </button>
                <button class="edit-btn" onclick="event.stopPropagation(); openEditModal('${company.id}')">
                    ✏️ Modifica
                </button>
            </div>
            <div class="company-comments">
                <input type="text" placeholder="Comentarios..." value="${company.comments || ''}"
                    onchange="updateCompanyComment('${company.id}', this.value)" 
                    onclick="event.stopPropagation()">
            </div>
        `;
        
        div.onclick = (e) => {
            if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') {
                toggleCompanySelection(company.id);
                map.setView([company.lat, company.lon], 16);
            }
        };
        
        container.appendChild(div);
    });
}

function updateCompanyStatus(companyId, status) {
    event.stopPropagation();
    const company = allCompanies.find(c => c.id === companyId);
    if (company) {
        company.status = company.status === status ? 'pending' : status;
        saveData();
        updateCompaniesList();
        addMarkersToMap();
    }
}

function updateCompanyComment(companyId, comment) {
    const company = allCompanies.find(c => c.id === companyId);
    if (company) {
        company.comments = comment;
        saveData();
    }
}

function toggleCompanySelection(companyId) {
    if (selectedCompanies.has(companyId)) {
        selectedCompanies.delete(companyId);
    } else {
        selectedCompanies.add(companyId);
    }
    saveSelectedCompanies();
    updateCompaniesList();
    updateStats();
    
    if (isFiltered) {
        addMarkersToMap();
    }
}

function updateStats() {
    document.getElementById('total-companies').textContent = allCompanies.length;
    document.getElementById('selected-count').textContent = selectedCompanies.size;
}

function buildStreetSearch() {
    const streets = new Set();
    allCompanies.forEach(c => {
        if (c.street) streets.add(c.street);
    });
    
    allStreets = Array.from(streets).sort();
}

function setupStreetAutocomplete() {
    const input = document.getElementById('street-input');
    const dropdown = document.getElementById('street-dropdown');
    
    if (!input || !dropdown) return;
    
    let highlightedIndex = -1;
    
    input.addEventListener('input', (e) => {
        const value = e.target.value.toLowerCase().trim();
        highlightedIndex = -1;
        
        if (!value) {
            dropdown.classList.remove('show');
            dropdown.innerHTML = '';
            return;
        }
        
        const filtered = allStreets.filter(street => 
            street.toLowerCase().includes(value)
        );
        
        if (filtered.length === 0) {
            dropdown.classList.remove('show');
            dropdown.innerHTML = '';
            return;
        }
        
        dropdown.innerHTML = filtered.map((street, index) => 
            `<div class="street-dropdown-item${selectedStreets.includes(street) ? ' selected' : ''}" data-street="${street}" data-index="${index}">
                ${street}
            </div>`
        ).join('');
        
        dropdown.classList.add('show');
    });
    
    input.addEventListener('keydown', (e) => {
        const items = dropdown.querySelectorAll('.street-dropdown-item');
        
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            highlightedIndex = Math.min(highlightedIndex + 1, items.length - 1);
            updateStreetHighlight(items, highlightedIndex);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            highlightedIndex = Math.max(highlightedIndex - 1, 0);
            updateStreetHighlight(items, highlightedIndex);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (highlightedIndex >= 0 && items[highlightedIndex]) {
                const street = items[highlightedIndex].dataset.street;
                toggleStreetSelection(street);
            }
        } else if (e.key === 'Escape') {
            dropdown.classList.remove('show');
            input.value = '';
            highlightedIndex = -1;
        }
    });
    
    dropdown.addEventListener('click', (e) => {
        const item = e.target.closest('.street-dropdown-item');
        if (item) {
            const street = item.dataset.street;
            toggleStreetSelection(street);
        }
    });
    
    document.addEventListener('click', (e) => {
        if (!input.contains(e.target) && !dropdown.contains(e.target)) {
            dropdown.classList.remove('show');
            highlightedIndex = -1;
        }
    });
}

function updateStreetHighlight(items, index) {
    items.forEach((item, i) => {
        if (i === index) {
            item.classList.add('highlighted');
            item.scrollIntoView({ block: 'nearest' });
        } else {
            item.classList.remove('highlighted');
        }
    });
}

function toggleStreetSelection(street) {
    const input = document.getElementById('street-input');
    const dropdown = document.getElementById('street-dropdown');
    
    const index = selectedStreets.indexOf(street);
    
    if (index >= 0) {
        // Rimuovi la strada
        selectedStreets.splice(index, 1);
    } else {
        // Aggiungi la strada (max 3)
        if (selectedStreets.length >= 3) {
            alert('Puedes seleccionar máximo 3 calles. Elimina una antes de agregar otra.');
            return;
        }
        selectedStreets.push(street);
    }
    
    // Aggiorna il dropdown per mostrare la selezione
    const items = dropdown.querySelectorAll('.street-dropdown-item');
    items.forEach(item => {
        if (item.dataset.street === street) {
            if (selectedStreets.includes(street)) {
                item.classList.add('selected');
            } else {
                item.classList.remove('selected');
            }
        }
    });
    
    input.value = '';
    updateSelectedStreetsDisplay();
    updateCompaniesList();
    addMarkersToMap();
}

function toggleLassoMode() {
    isLassoMode = !isLassoMode;
    const btn = document.getElementById('lasso-btn');
    const closeLassoBtn = document.getElementById('close-lasso-btn');
    
    if (isLassoMode) {
        btn.classList.add('active');
        btn.textContent = '✖️ Cancelar Lasso';
        map.getContainer().style.cursor = 'crosshair';
        map.on('click', startLasso);
        closeLassoBtn.style.display = 'none';
    } else {
        btn.classList.remove('active');
        btn.textContent = '🖊️ Selección Lasso';
        map.getContainer().style.cursor = '';
        map.off('click', startLasso);
        map.off('click', addLassoPoint);
        // Riabilita movimento
        map.dragging.enable();
        map.touchZoom.enable();
        map.doubleClickZoom.enable();
        map.scrollWheelZoom.enable();
        map.boxZoom.enable();
        map.keyboard.enable();
        
        if (lassoLayer) {
            map.removeLayer(lassoLayer);
            lassoLayer = null;
        }
        if (lassoStartMarker) {
            map.removeLayer(lassoStartMarker);
            lassoStartMarker = null;
        }
        // Rimuovi tutti i marker dei punti
        lassoPointMarkers.forEach(marker => {
            map.removeLayer(marker);
        });
        lassoPointMarkers = [];
        closeLassoBtn.style.display = 'none';
        lassoPoints = [];
        isNearStartPoint = false;
    }
}

function startLasso(e) {
    e.originalEvent.preventDefault();
    
    // Prima volta: inizializza il lasso
    if (lassoPoints.length === 0) {
        lassoPoints = [[e.latlng.lat, e.latlng.lng]];
        isNearStartPoint = false;
        
        // Mostra il pulsante "Chiudi Lasso"
        const closeLassoBtn = document.getElementById('close-lasso-btn');
        closeLassoBtn.style.display = 'block';
        
        // Crea marker visivo per il punto iniziale
        if (lassoStartMarker) {
            map.removeLayer(lassoStartMarker);
        }
        lassoStartMarker = L.circleMarker([e.latlng.lat, e.latlng.lng], {
            radius: 10,
            fillColor: '#667eea',
            color: '#ffffff',
            weight: 3,
            opacity: 1,
            fillOpacity: 0.8
        }).addTo(map);
        
        // Blocca completamente movimento e zoom
        map.dragging.disable();
        map.touchZoom.disable();
        map.doubleClickZoom.disable();
        map.scrollWheelZoom.disable();
        map.boxZoom.disable();
        map.keyboard.disable();
        
        // Ogni tap successivo aggiunge un punto
        map.on('click', addLassoPoint);
    }
}

function addLassoPoint(e) {
    e.originalEvent.preventDefault();
    
    const newPoint = [e.latlng.lat, e.latlng.lng];
    lassoPoints.push(newPoint);
    
    // Aggiungi un piccolo marker temporaneo per il punto
    const pointMarker = L.circleMarker(newPoint, {
        radius: 4,
        fillColor: '#667eea',
        color: '#ffffff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.8
    }).addTo(map);
    
    // Salva il marker per rimuoverlo dopo
    lassoPointMarkers.push(pointMarker);
    
    // Ridisegna la linea
    if (lassoLayer) {
        map.removeLayer(lassoLayer);
    }
    
    lassoLayer = L.polyline(lassoPoints, {
        color: '#667eea',
        weight: 3,
        opacity: 0.8,
        dashArray: '5, 10'
    }).addTo(map);
}

function continueLasso(e) {
    if (e.originalEvent && e.originalEvent.type.startsWith('touch')) {
        e.originalEvent.preventDefault();
    }
    
    lassoPoints.push([e.latlng.lat, e.latlng.lng]);
    
    // Controlla se siamo vicini al punto iniziale per chiusura automatica (100 metri)
    if (lassoPoints.length > 3) {
        const startPoint = L.latLng(lassoPoints[0][0], lassoPoints[0][1]);
        const currentPoint = L.latLng(e.latlng.lat, e.latlng.lng);
        const distance = map.distance(startPoint, currentPoint);
        
        // Cambia colore del marker quando sei vicino (entro 150 metri)
        if (distance < 150 && !isNearStartPoint) {
            isNearStartPoint = true;
            if (lassoStartMarker) {
                lassoStartMarker.setStyle({
                    fillColor: '#10b981',
                    color: '#ffffff',
                    weight: 4,
                    radius: 10,
                    className: 'lasso-start-marker-glow'
                });
            }
        } else if (distance >= 150 && isNearStartPoint) {
            isNearStartPoint = false;
            if (lassoStartMarker) {
                lassoStartMarker.setStyle({
                    fillColor: '#667eea',
                    color: '#ffffff',
                    weight: 3,
                    radius: 8
                });
            }
        }
        
        // Se siamo entro 100 metri dal punto iniziale, chiudi automaticamente
        if (distance < 100) {
            endLasso(e);
            return;
        }
    }
    
    if (lassoLayer) {
        map.removeLayer(lassoLayer);
    }
    
    lassoLayer = L.polyline(lassoPoints, {
        color: '#667eea',
        weight: 3,
        opacity: 0.8,
        dashArray: '5, 10'
    }).addTo(map);
}

function endLasso(e) {
    if (e && e.originalEvent && e.originalEvent.type.startsWith('touch')) {
        e.originalEvent.preventDefault();
    }
    
    map.off('mousemove', continueLasso);
    map.off('mouseup', endLasso);
    map.off('touchmove', continueLasso);
    map.off('touchend', endLasso);
    map.dragging.enable();
    map.touchZoom.enable();
    map.doubleClickZoom.enable();
    map.scrollWheelZoom.enable();
    
    // Rimuovi il marker del punto iniziale
    if (lassoStartMarker) {
        map.removeLayer(lassoStartMarker);
        lassoStartMarker = null;
    }
    
    isNearStartPoint = false;
    
    if (lassoPoints.length < 3) {
        if (lassoLayer) map.removeLayer(lassoLayer);
        lassoPoints = [];
        return;
    }

    lassoPoints.push(lassoPoints[0]);
    
    if (lassoLayer) map.removeLayer(lassoLayer);
    
    lassoLayer = L.polygon(lassoPoints, {
        color: '#667eea',
        fillColor: '#667eea',
        fillOpacity: 0.2,
        weight: 2
    }).addTo(drawnItems);

    selectCompaniesInPolygon(lassoPoints);
    
    toggleLassoMode();
}

function completeLasso() {
    // Rimuovi listener per tap
    map.off('click', addLassoPoint);
    
    // Riabilita movimento e zoom
    map.dragging.enable();
    map.touchZoom.enable();
    map.doubleClickZoom.enable();
    map.scrollWheelZoom.enable();
    map.boxZoom.enable();
    map.keyboard.enable();
    
    // Rimuovi il marker del punto iniziale
    if (lassoStartMarker) {
        map.removeLayer(lassoStartMarker);
        lassoStartMarker = null;
    }
    
    // Rimuovi tutti i marker dei punti intermedi
    lassoPointMarkers.forEach(marker => {
        map.removeLayer(marker);
    });
    lassoPointMarkers = [];
    
    isNearStartPoint = false;
    
    if (lassoPoints.length < 3) {
        if (lassoLayer) map.removeLayer(lassoLayer);
        lassoPoints = [];
        return;
    }

    lassoPoints.push(lassoPoints[0]);
    
    if (lassoLayer) map.removeLayer(lassoLayer);
    
    lassoLayer = L.polygon(lassoPoints, {
        color: '#667eea',
        fillColor: '#667eea',
        fillOpacity: 0.2,
        weight: 2
    }).addTo(drawnItems);

    selectCompaniesInPolygon(lassoPoints);
    
    toggleLassoMode();
}

function selectCompaniesInPolygon(polygon) {
    allCompanies.forEach(company => {
        const point = L.latLng(company.lat, company.lon);
        if (isPointInPolygon(point, polygon)) {
            selectedCompanies.add(company.id);
        }
    });
    
    saveSelectedCompanies();
    updateCompaniesList();
    updateStats();
    
    // Attiva automaticamente il filtro per mostrare solo le aziende selezionate
    if (!isFiltered) {
        toggleFilter();
    }
    
    alert(`${selectedCompanies.size} empresas seleccionadas - Mostrando solo seleccionadas`);
}

function isPointInPolygon(point, polygon) {
    const x = point.lat;
    const y = point.lng;
    let inside = false;
    
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i][0], yi = polygon[i][1];
        const xj = polygon[j][0], yj = polygon[j][1];
        
        const intersect = ((yi > y) !== (yj > y))
            && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    
    return inside;
}

function toggleFilter() {
    isFiltered = !isFiltered;
    const btn = document.getElementById('filter-btn');
    
    if (isFiltered) {
        btn.classList.add('active');
        btn.textContent = '👁️ Mostrar Todas';
    } else {
        btn.classList.remove('active');
        btn.textContent = '👁️ Solo Seleccionadas';
    }
    
    updateCompaniesList();
    addMarkersToMap();
}

function toggleEditMode() {
    isEditMode = !isEditMode;
    const btn = document.getElementById('edit-mode-btn');
    
    if (isEditMode) {
        btn.classList.add('active');
        btn.textContent = '✔️ Modalità Modifica ON';
    } else {
        btn.classList.remove('active');
        btn.textContent = '✏️ Modalità Modifica';
    }
    
    addMarkersToMap();
}

function resetView() {
    // Non cambiare zoom/posizione, solo resetta i filtri
    drawnItems.clearLayers();
    selectedCompanies.clear();
    saveSelectedCompanies();
    isFiltered = false;
    
    // Reset street selection
    selectedStreets = [];
    const streetInput = document.getElementById('street-input');
    if (streetInput) {
        streetInput.value = '';
    }
    const streetDropdown = document.getElementById('street-dropdown');
    if (streetDropdown) {
        streetDropdown.classList.remove('show');
        streetDropdown.innerHTML = '';
    }
    
    document.getElementById('filter-btn').classList.remove('active');
    document.getElementById('filter-btn').textContent = '👁️ Solo Seleccionadas';
    updateSelectedStreetsDisplay();
    addMarkersToMap();
    updateCompaniesList();
    updateStats();
}

function createOptimalRoute() {
    const selected = allCompanies.filter(c => selectedCompanies.has(c.id));
    
    if (selected.length < 2) {
        alert('Selecciona al menos 2 empresas para crear un itinerario');
        return;
    }
    
    const sorted = nearestNeighborSort(selected);
    
    const routePoints = sorted.map(c => [c.lat, c.lon]);
    
    drawnItems.clearLayers();
    
    const routeLine = L.polyline(routePoints, {
        color: '#667eea',
        weight: 3,
        opacity: 0.7
    }).addTo(drawnItems);
    
    sorted.forEach((company, index) => {
        L.marker([company.lat, company.lon], {
            icon: L.divIcon({
                className: 'route-marker',
                html: `<div style="background: #667eea; color: white; width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 12px; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.3);">${index + 1}</div>`,
                iconSize: [24, 24],
                iconAnchor: [12, 12]
            })
        }).addTo(drawnItems).bindPopup(`
            <strong>${index + 1}. ${company.name}</strong><br>
            <small>${company.address}</small>
        `);
    });
    
    map.fitBounds(routeLine.getBounds(), { padding: [50, 50] });
    
    alert(`Itinerario creado con ${selected.length} empresas`);
}

function nearestNeighborSort(companies) {
    if (companies.length === 0) return [];
    
    const sorted = [companies[0]];
    const remaining = companies.slice(1);
    
    while (remaining.length > 0) {
        const current = sorted[sorted.length - 1];
        let nearestIndex = 0;
        let minDist = distance(current, remaining[0]);
        
        for (let i = 1; i < remaining.length; i++) {
            const dist = distance(current, remaining[i]);
            if (dist < minDist) {
                minDist = dist;
                nearestIndex = i;
            }
        }
        
        sorted.push(remaining[nearestIndex]);
        remaining.splice(nearestIndex, 1);
    }
    
    return sorted;
}

function distance(c1, c2) {
    const lat1 = c1.lat * Math.PI / 180;
    const lat2 = c2.lat * Math.PI / 180;
    const dLat = (c2.lat - c1.lat) * Math.PI / 180;
    const dLon = (c2.lon - c1.lon) * Math.PI / 180;
    
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1) * Math.cos(lat2) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    
    return 6371 * c;
}

function exportData() {
    const selected = allCompanies.filter(c => selectedCompanies.has(c.id));
    
    let csv = 'Nombre,Dirección,Ciudad,Código Postal,Calle,Estado,Comentarios,Latitud,Longitud\n';
    
    selected.forEach(c => {
        const statusText = {
            'abierto': 'Abierto al comité',
            'nointeresado': 'No interesado',
            'seguimiento': 'Seguimiento',
            'pending': 'Pendiente'
        }[c.status];
        
        csv += `"${c.name}","${c.address}","${c.city}","${c.postalCode}","${c.street}","${statusText}","${c.comments || ''}",${c.lat},${c.lon}\n`;
    });
    
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `empresas_${new Date().toISOString().slice(0,10)}.csv`;
    link.click();
}

document.addEventListener('DOMContentLoaded', () => {
    initMap();
    
    document.getElementById('company-search').addEventListener('input', updateCompaniesList);
    
    document.getElementById('edit-mode-btn').addEventListener('click', toggleEditMode);
    document.getElementById('lasso-btn').addEventListener('click', toggleLassoMode);
    document.getElementById('close-lasso-btn').addEventListener('click', () => {
        if (lassoPoints.length > 2) {
            completeLasso();
        }
    });
    document.getElementById('filter-btn').addEventListener('click', toggleFilter);
    document.getElementById('reset-btn').addEventListener('click', resetView);
    document.getElementById('route-btn').addEventListener('click', createOptimalRoute);
    document.getElementById('export-btn').addEventListener('click', exportData);
    
    // Mobile menu toggle
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    
    if (mobileMenuBtn) {
        mobileMenuBtn.addEventListener('click', () => {
            sidebar.classList.toggle('open');
            overlay.classList.toggle('show');
        });
    }
    
    if (overlay) {
        overlay.addEventListener('click', () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('show');
        });
    }
});

function removeStreet(index) {
    // Rimuovi la strada dall'array
    selectedStreets.splice(index, 1);
    
    updateSelectedStreetsDisplay();
    updateCompaniesList();
    addMarkersToMap();
}

function updateSelectedStreetsDisplay() {
    const container = document.getElementById('selected-streets');
    container.innerHTML = selectedStreets.map((street, index) =>
        `<div class="street-tag">
            ${street}
            <span class="remove" onclick="removeStreet(${index})">×</span>
        </div>`
    ).join('');
}

function openEditModal(companyId) {
    const company = allCompanies.find(c => c.id === companyId);
    if (!company) return;
    
    currentEditingCompany = company;
    
    document.getElementById('edit-name').value = company.name || '';
    document.getElementById('edit-address').value = company.address || '';
    document.getElementById('edit-city').value = company.city || '';
    document.getElementById('edit-postalcode').value = company.postalCode || '';
    document.getElementById('edit-lat').value = company.lat || '';
    document.getElementById('edit-lon').value = company.lon || '';
    
    document.getElementById('edit-modal').classList.add('show');
}

function closeEditModal() {
    document.getElementById('edit-modal').classList.remove('show');
    currentEditingCompany = null;
}

async function saveCompanyEdit() {
    if (!currentEditingCompany) return;
    
    const updatedCompany = {
        id: currentEditingCompany.id,
        name: document.getElementById('edit-name').value,
        address: document.getElementById('edit-address').value,
        city: document.getElementById('edit-city').value,
        postalCode: document.getElementById('edit-postalcode').value,
        lat: parseFloat(document.getElementById('edit-lat').value),
        lon: parseFloat(document.getElementById('edit-lon').value),
        status: currentEditingCompany.status,
        comments: currentEditingCompany.comments,
        street: currentEditingCompany.street
    };
    
    try {
        const response = await fetch('/api/update-company', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updatedCompany)
        });
        
        const result = await response.json();
        
        if (result.success) {
            Object.assign(currentEditingCompany, updatedCompany);
            
            closeEditModal();
            updateCompaniesList();
            addMarkersToMap();
            
            console.log('✓ Azienda aggiornata con successo');
        } else {
            alert('Errore durante il salvataggio: ' + result.error);
        }
    } catch (error) {
        console.error('Errore:', error);
        alert('Errore durante il salvataggio dell\'azienda');
    }
}

async function updateCompanyCoordinates(companyId, lat, lon) {
    const company = allCompanies.find(c => c.id === companyId);
    if (!company) return;
    
    company.lat = lat;
    company.lon = lon;
    
    const updatedCompany = {
        id: company.id,
        name: company.name,
        address: company.address,
        city: company.city,
        postalCode: company.postalCode,
        lat: lat,
        lon: lon,
        status: company.status,
        comments: company.comments,
        street: company.street
    };
    
    try {
        const response = await fetch('/api/update-company', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updatedCompany)
        });
        
        const result = await response.json();
        
        if (result.success) {
            console.log('✓ Coordinate aggiornate con successo');
        } else {
            console.error('Errore durante il salvataggio delle coordinate');
        }
    } catch (error) {
        console.error('Errore:', error);
    }
}

// Auto-sincronizzazione ogni 5 secondi per vedere modifiche di altri utenti
async function autoSyncData() {
    try {
        const response = await fetch('/api/load-data');
        const db = await response.json();
        
        if (db.companies) {
            let hasChanges = false;
            
            Object.keys(db.companies).forEach(companyId => {
                const company = allCompanies.find(c => c.id === companyId);
                if (company) {
                    const savedData = db.companies[companyId];
                    
                    // Aggiorna solo se il dato remoto è più recente
                    if (savedData.lastModified && savedData.lastModified > (company.lastModified || 0)) {
                        // Aggiorna tutti i campi
                        if (savedData.status !== undefined && savedData.status !== company.status) {
                            company.status = savedData.status;
                            hasChanges = true;
                        }
                        if (savedData.comments !== undefined && savedData.comments !== company.comments) {
                            company.comments = savedData.comments;
                            hasChanges = true;
                        }
                        if (savedData.name !== undefined && savedData.name !== company.name) {
                            company.name = savedData.name;
                            hasChanges = true;
                        }
                        if (savedData.address !== undefined && savedData.address !== company.address) {
                            company.address = savedData.address;
                            hasChanges = true;
                        }
                        if (savedData.city !== undefined && savedData.city !== company.city) {
                            company.city = savedData.city;
                            hasChanges = true;
                        }
                        if (savedData.postalCode !== undefined && savedData.postalCode !== company.postalCode) {
                            company.postalCode = savedData.postalCode;
                            hasChanges = true;
                        }
                        if (savedData.lat !== undefined && savedData.lat !== company.lat) {
                            company.lat = savedData.lat;
                            hasChanges = true;
                        }
                        if (savedData.lon !== undefined && savedData.lon !== company.lon) {
                            company.lon = savedData.lon;
                            hasChanges = true;
                        }
                        if (savedData.street !== undefined && savedData.street !== company.street) {
                            company.street = savedData.street;
                            hasChanges = true;
                        }
                        
                        company.lastModified = savedData.lastModified;
                    }
                }
            });
            
            if (hasChanges) {
                console.log('🔄 Dati aggiornati da altri utenti');
                updateCompaniesList();
                addMarkersToMap();
            }
        }
    } catch (error) {
        console.error('Errore auto-sync:', error);
    }
}

// Avvia auto-sync ogni 5 secondi
setInterval(autoSyncData, 5000);
