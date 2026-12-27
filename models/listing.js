
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const listingSchema = new Schema({

    title: {
        type: String,
        required: true,
        trim: true,
        minlength: 3
    },

    description: {
        type: String,
        required: true,
        trim: true,
        minlength: 10
    },

    image: {
        filename: {
            type: String,
            default: "listingimage"
        },

        url: {
            type: String,
            required: true
        }
    },

    price: {
        type: Number,
        required: true,
        min: 1
    },

    location: {
        type: String,
        required: true,
        trim: true
    },

    country: {
        type: String,
        required: true,
        trim: true
    },

    // Property category
    category: {
        type: String,
        enum: [
            "Beach",
            "Mountain",
            "Villa",
            "Apartment",
            "House",
            "Cabin",
            "Other"
        ],
        default: "Other"
    },

    // Map coordinates
    latitude: {
        type: Number
    },

    longitude: {
        type: Number
    },

    // Property owner
    owner: {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: false
    },

    isDeleted: {
        type: Boolean,
        default: false
    }

}, { timestamps: true });

const Listing = mongoose.model("Listing", listingSchema);

module.exports = Listing;
