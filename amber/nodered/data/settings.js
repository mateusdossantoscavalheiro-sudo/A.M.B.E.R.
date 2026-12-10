module.exports = {
    flowFile: 'flows.json',
    flowFilePretty: true,

    uiPort: process.env.PORT || 1880,

    diagnostics: {
        enabled: true,
        ui: true,
    },

    runtimeState: {
        enabled: false,
        ui: false,
    },

    logging: {
        console: {
            level: "info",
            metrics: false,
            audit: false
        }
    },

    exportGlobalContextKeys: false,

    editorTheme: {
        page: {
            title: "A.M.B.E.R. | Node-RED SCADA"
        },
        header: {
            title: "A.M.B.E.R. · SCADA Linha de Montagem"
        },
        palette: {},
        projects: {
            enabled: false
        },
        tours: false
    },

    functionExternalModules: false,
    functionTimeout: 5000,
    debugMaxLength: 1000
};
