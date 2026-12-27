const {
    SchemaField,
    NumberField,
    StringField
} = foundry.data.fields;

function numberField(initial = 0) {
    return new NumberField({
        required: true,
        nullable: false,
        integer: true,
        initial
    });
}

export class TTBNpcData
    extends foundry.abstract.TypeDataModel {

    static defineSchema() {
        return {
            wounds: new SchemaField({
                value: numberField(4),

                max: new NumberField({
                    required: true,
                    nullable: false,
                    integer: true,
                    min: 1,
                    initial: 4
                })
            }),

            activeValues: new SchemaField({
                initiative: new SchemaField({
                    value: numberField(0)
                })
            }),

            notes: new StringField({
                required: false,
                blank: true,
                initial: ""
            })
        };
    }
}